using System.Data;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using FoodVision.Tables.Infrastructure.Postgres;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodVision.Api.Services;

public sealed record AssistantChatRequest(
    string Question,
    string Scope = "all",
    string? From = null,
    string? To = null,
    string? PeriodLabel = null);

public sealed record AssistantToolCallLog(
    string Tool,
    string Summary,
    int RowCount);

public sealed record AssistantChatResponse(
    string Answer,
    string Model,
    bool UsedLiveDb,
    bool UsedLlm,
    IReadOnlyList<AssistantToolCallLog> ToolCalls,
    string? SuggestedPage = null,
    string? SuggestedLabel = null);

public sealed partial class AssistantService(
    IServiceScopeFactory scopeFactory,
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration,
    ILogger<AssistantService> logger)
{
    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    [GeneratedRegex(@"\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do|execute|set|vacuum|comment|lock)\b", RegexOptions.IgnoreCase)]
    private static partial Regex ForbiddenSqlRegex();

    [GeneratedRegex(@"^\s*select\b", RegexOptions.IgnoreCase)]
    private static partial Regex StartsWithSelectRegex();

    private string OllamaBaseUrl =>
        (configuration["Ollama:BaseUrl"] ?? Environment.GetEnvironmentVariable("OLLAMA_BASE_URL") ?? "http://host.docker.internal:11434")
        .TrimEnd('/');

    private string OllamaModel =>
        configuration["Ollama:Model"] ?? Environment.GetEnvironmentVariable("OLLAMA_MODEL") ?? "qwen2.5:3b";

    public async Task<AssistantChatResponse> ChatAsync(
        AssistantChatRequest request,
        CancellationToken ct = default)
    {
        var question = (request.Question ?? "").Trim();
        if (string.IsNullOrWhiteSpace(question))
        {
            return new AssistantChatResponse(
                "Задайте вопрос о столах, загрузке зала, событиях, персонале или планировании смен.",
                OllamaModel,
                false,
                false,
                []);
        }

        var toolLogs = new List<AssistantToolCallLog>();
        var scope = string.IsNullOrWhiteSpace(request.Scope) ? "all" : request.Scope.Trim();

        try
        {
            var client = httpClientFactory.CreateClient("ollama");
            var systemPrompt = $"""
                Ты — аналитический ИИ-помощник платформы видеоаналитики ресторанов Restovision (FoodVision).
                Отвечай ТОЛЬКО связным человеческим текстом на грамотном русском языке (НИКОГДА не выводи сырой JSON, списки с \uXXXX или программный код).
                Отвечай кратко, точно и строго на основе данных из PostgreSQL.
                Никогда не выдумывай цифры, названия столов или события — всегда сначала вызывай инструменты.
                Правила выбора инструмента:
                - Состояние столов и гости за столами -> вызывай get_tables_status
                - Посты персонала, кассир/хостес, присутствие на посту, телефон -> вызывай get_staff_posts
                - События, SLA, уборка, задержки -> вызывай get_recent_events
                - Загрузка зала, пик гостей, среднее время визита/подхода -> вызывай get_occupancy_metrics
                - Нормативы и планы смен -> вызывай get_rules_and_plans
                - Используй run_readonly_sql только для нестандартных агрегаций SELECT к таблицам схемы tables (table_session_states, table_zones, table_events, occupancy_snapshots, occupancy_sessions, staff_post_stats, shift_plans).
                Текущий контекст пользователя: филиал='{scope}', период='{request.PeriodLabel ?? "Неделя"}' ({request.From ?? "?"} — {request.To ?? "?"}).
                Точные названия филиалов: 'pat' — «На Патриарших», 'pok' — «На Покровке», 'all' — вся сеть.
                """;

            var messages = new JsonArray
            {
                new JsonObject { ["role"] = "system", ["content"] = systemPrompt },
                new JsonObject { ["role"] = "user", ["content"] = question },
            };

            var tools = BuildToolDefinitions();

            for (var round = 0; round < 4; round++)
            {
                var body = new JsonObject
                {
                    ["model"] = OllamaModel,
                    ["stream"] = false,
                    ["keep_alive"] = "30m",
                    ["options"] = new JsonObject
                    {
                        ["temperature"] = 0.15,
                        ["num_ctx"] = 4096,
                        ["num_predict"] = 600,
                        ["repeat_penalty"] = 1.15,
                    },
                    ["messages"] = JsonNode.Parse(messages.ToJsonString()),
                    ["tools"] = JsonNode.Parse(tools.ToJsonString()),
                };

                using var httpReq = new HttpRequestMessage(HttpMethod.Post, $"{OllamaBaseUrl}/api/chat")
                {
                    Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"),
                };
                using var httpRes = await client.SendAsync(httpReq, ct);
                if (!httpRes.IsSuccessStatusCode)
                {
                    logger.LogWarning("Ollama /api/chat returned {Status}", httpRes.StatusCode);
                    break;
                }

                var rawJson = await httpRes.Content.ReadAsStringAsync(ct);
                var parsed = JsonNode.Parse(rawJson);
                var msgNode = parsed?["message"];
                if (msgNode is null) break;

                messages.Add(JsonNode.Parse(msgNode.ToJsonString()));

                var toolCalls = msgNode["tool_calls"]?.AsArray();
                if (toolCalls is null || toolCalls.Count == 0)
                {
                    var answer = msgNode["content"]?.GetValue<string>()?.Trim();
                    if (!string.IsNullOrWhiteSpace(answer))
                    {
                        var (sPage, sLabel) = InferSuggestedRoute(question);
                        return new AssistantChatResponse(
                            answer,
                            OllamaModel,
                            toolLogs.Count > 0,
                            true,
                            toolLogs,
                            sPage,
                            sLabel);
                    }
                    break;
                }

                foreach (var tc in toolCalls)
                {
                    var fnName = tc?["function"]?["name"]?.GetValue<string>() ?? "";
                    var argsNode = tc?["function"]?["arguments"] as JsonObject ?? new JsonObject();
                    var (resultJson, summary, count) = await ExecuteToolAsync(fnName, argsNode, scope, request.From, request.To, ct);
                    toolLogs.Add(new AssistantToolCallLog(fnName, summary, count));
                    messages.Add(new JsonObject
                    {
                        ["role"] = "tool",
                        ["name"] = fnName,
                        ["content"] = resultJson,
                    });
                }
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Ollama chat failed, falling back to direct PostgreSQL summary");
        }

        // Graceful DB-grounded fallback if Ollama is unreachable or returned empty
        return await BuildDirectDbFallbackAsync(question, scope, request.From, request.To, toolLogs, ct);
    }

    private static JsonArray BuildToolDefinitions() => new()
    {
        MakeTool(
            "get_tables_status",
            "Получить текущее состояние столов в ресторанах (занятость, число гостей, статус уборки, личные вещи) из PostgreSQL.",
            new JsonObject
            {
                ["restaurant_id"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "ID филиала: 'pat' (На Патриарших), 'pok' (На Покровке) или 'all'",
                },
            }),
        MakeTool(
            "get_recent_events",
            "Получить последние события видеоаналитики из PostgreSQL (ожидание, нарушения SLA, уборка, посты персонала, телефон на посту).",
            new JsonObject
            {
                ["restaurant_id"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "ID филиала ('pat', 'pok', 'all')",
                },
                ["event_type"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "Опциональный тип события (SlaOverdue, CleaningRequired, PostUnattended, PhoneUsageDetected, StaffApproached, PeopleArrived)",
                },
                ["limit"] = new JsonObject
                {
                    ["type"] = "integer",
                    ["description"] = "Максимум записей (по умолчанию 15)",
                },
            }),
        MakeTool(
            "get_occupancy_metrics",
            "Получить агрегированную статистику загрузки зала и визитов за период (пик гостей, средняя загрузка по часам и дням, среднее время первого подхода и уборки).",
            new JsonObject
            {
                ["restaurant_id"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "ID филиала ('pat', 'pok', 'all')",
                },
            }),
        MakeTool(
            "get_staff_posts",
            "Получить сводку по стационарным постам персонала и зонам отдыха (присутствие %, активное время, простой, эпизоды телефона).",
            new JsonObject
            {
                ["restaurant_id"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "ID филиала ('pat', 'pok', 'all')",
                },
            }),
        MakeTool(
            "get_rules_and_plans",
            "Получить текущие нормативы обслуживания/уборки/персонала и сохранённые планы смен из PostgreSQL.",
            new JsonObject()),
        MakeTool(
            "run_readonly_sql",
            "Выполнить безопасный SELECT-запрос к схеме tables PostgreSQL (table_session_states, table_zones, table_events, occupancy_snapshots, occupancy_sessions, staff_post_stats, shift_plans).",
            new JsonObject
            {
                ["sql"] = new JsonObject
                {
                    ["type"] = "string",
                    ["description"] = "SQL запрос SELECT (только чтение, до 50 строк)",
                },
            },
            ["sql"]),
    };

    private static JsonObject MakeTool(
        string name,
        string description,
        JsonObject properties,
        string[]? required = null)
    {
        var paramsObj = new JsonObject
        {
            ["type"] = "object",
            ["properties"] = properties,
        };
        if (required is { Length: > 0 })
        {
            var reqArr = new JsonArray();
            foreach (var r in required) reqArr.Add(r);
            paramsObj["required"] = reqArr;
        }
        return new JsonObject
        {
            ["type"] = "function",
            ["function"] = new JsonObject
            {
                ["name"] = name,
                ["description"] = description,
                ["parameters"] = paramsObj,
            },
        };
    }

    private async Task<(string Json, string Summary, int Count)> ExecuteToolAsync(
        string toolName,
        JsonObject args,
        string defaultScope,
        string? from,
        string? to,
        CancellationToken ct)
    {
        var restId = args["restaurant_id"]?.GetValue<string>()?.Trim();
        if (string.IsNullOrWhiteSpace(restId)) restId = defaultScope;

        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null)
            return ("{\"error\":\"PostgreSQL не подключён\"}", "БД недоступна", 0);

        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

        try
        {
            switch (toolName)
            {
                case "get_tables_status":
                {
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = """
                        SELECT z.restaurant_id, z.name AS table_id, z.capacity,
                               COALESCE(s.people_count, 0) AS people_count,
                               COALESCE(s.is_occupied, false) AS is_occupied,
                               COALESCE(s.has_belongings, false) AS has_belongings,
                               COALESCE(s.cleaning_status, 'Ready') AS cleaning_status,
                               COALESCE(s.video_freshness, 'Fresh') AS video_freshness
                        FROM tables.table_zones z
                        LEFT JOIN tables.table_session_states s
                          ON s.restaurant_id = z.restaurant_id AND s.table_id = z.name
                        WHERE z.is_active = TRUE
                          AND z.zone_type = 'table'
                          AND (@rid = 'all' OR z.restaurant_id = @rid)
                        ORDER BY z.restaurant_id, z.name
                        LIMIT 50
                        """;
                    cmd.Parameters.Add(new NpgsqlParameter("rid", restId));
                    var rows = await ReadRowsAsync(cmd, ct);
                    return (JsonSerializer.Serialize(rows, JsonOpts), $"Столы ({restId})", rows.Count);
                }

                case "get_recent_events":
                {
                    var eventType = args["event_type"]?.GetValue<string>()?.Trim();
                    var limit = 8;
                    if (args["limit"] is not null && int.TryParse(args["limit"]!.ToString(), out var parsedLimit))
                        limit = Math.Clamp(parsedLimit, 1, 12);

                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = """
                        SELECT e.session_id, e.table_id, e.event_type, e.description,
                               e.video_position_seconds, e.timestamp,
                               COALESCE(r.status, 'new') AS review_status
                        FROM tables.table_events e
                        LEFT JOIN tables.event_reviews r ON r.event_id = e.id::text
                        WHERE (@rid = 'all' OR e.session_id LIKE @ridPrefix)
                          AND (CAST(@etype AS varchar) IS NULL OR e.event_type = CAST(@etype AS varchar))
                        ORDER BY e.timestamp DESC
                        LIMIT @lim
                        """;
                    cmd.Parameters.Add(new NpgsqlParameter("rid", NpgsqlTypes.NpgsqlDbType.Varchar) { Value = restId });
                    cmd.Parameters.Add(new NpgsqlParameter("ridPrefix", NpgsqlTypes.NpgsqlDbType.Varchar) { Value = $"{restId}-%" });
                    cmd.Parameters.Add(new NpgsqlParameter("etype", NpgsqlTypes.NpgsqlDbType.Varchar)
                    {
                        Value = string.IsNullOrWhiteSpace(eventType) ? DBNull.Value : eventType,
                    });
                    cmd.Parameters.Add(new NpgsqlParameter("lim", NpgsqlTypes.NpgsqlDbType.Integer) { Value = limit });
                    var rows = await ReadRowsAsync(cmd, ct);

                    await using var cntCmd = conn.CreateCommand();
                    cntCmd.CommandText = """
                        SELECT event_type, COUNT(*)::int AS count
                        FROM tables.table_events
                        WHERE (@rid = 'all' OR session_id LIKE @ridPrefix)
                        GROUP BY event_type
                        ORDER BY count DESC
                        """;
                    cntCmd.Parameters.Add(new NpgsqlParameter("rid", NpgsqlTypes.NpgsqlDbType.Varchar) { Value = restId });
                    cntCmd.Parameters.Add(new NpgsqlParameter("ridPrefix", NpgsqlTypes.NpgsqlDbType.Varchar) { Value = $"{restId}-%" });
                    var counts = await ReadRowsAsync(cntCmd, ct);

                    var payload = new { total_events = counts.Sum(r => Convert.ToInt32(r["count"] ?? 0)), counts_by_type = counts, events = rows };
                    return (JsonSerializer.Serialize(payload, JsonOpts), $"События ({restId})", rows.Count);
                }

                case "get_occupancy_metrics":
                {
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = """
                        SELECT restaurant_id,
                               COUNT(*) AS snapshots_count,
                               COALESCE(MAX(total_guests), 0) AS peak_guests,
                               ROUND(COALESCE(AVG(total_guests), 0)::numeric, 1) AS avg_guests,
                               COALESCE(MAX(total_capacity), 0) AS total_capacity,
                               MIN(recorded_at) AS first_at,
                               MAX(recorded_at) AS last_at
                        FROM tables.occupancy_snapshots
                        WHERE (@rid = 'all' OR restaurant_id = @rid)
                        GROUP BY restaurant_id
                        """;
                    cmd.Parameters.Add(new NpgsqlParameter("rid", restId));
                    var snapRows = await ReadRowsAsync(cmd, ct);

                    await using var cmdSess = conn.CreateCommand();
                    cmdSess.CommandText = """
                        SELECT restaurant_id,
                               COUNT(*) AS total_visits,
                               COUNT(*) FILTER (WHERE sla_violated) AS sla_violations,
                               COALESCE(SUM(staff_visits_count), 0) AS staff_approaches,
                               ROUND(COALESCE(AVG(first_contact_at), 0)::numeric, 1) AS avg_first_contact_sec,
                               ROUND(COALESCE(AVG(cleaning_duration_seconds), 0)::numeric, 1) AS avg_cleaning_sec
                        FROM tables.occupancy_sessions
                        WHERE (@rid = 'all' OR restaurant_id = @rid)
                        GROUP BY restaurant_id
                        """;
                    cmdSess.Parameters.Add(new NpgsqlParameter("rid", restId));
                    var sessRows = await ReadRowsAsync(cmdSess, ct);

                    var combined = new { snapshots = snapRows, sessions = sessRows, from, to };
                    return (JsonSerializer.Serialize(combined, JsonOpts), $"Загрузка и визиты ({restId})", snapRows.Count + sessRows.Count);
                }

                case "get_staff_posts":
                {
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = """
                        SELECT restaurant_id, zone_name, zone_type, role,
                               present_now, ROUND(presence_pct::numeric, 1) AS presence_pct,
                               ROUND(present_seconds::numeric, 1) AS present_seconds,
                               ROUND(absent_seconds::numeric, 1) AS absent_seconds,
                               phone_incidents, incidents_count
                        FROM tables.staff_post_stats
                        WHERE (@rid = 'all' OR restaurant_id = @rid)
                        ORDER BY restaurant_id, zone_name
                        """;
                    cmd.Parameters.Add(new NpgsqlParameter("rid", restId));
                    var rows = await ReadRowsAsync(cmd, ct);
                    return (JsonSerializer.Serialize(rows, JsonOpts), $"Посты персонала ({restId})", rows.Count);
                }

                case "get_rules_and_plans":
                {
                    await using var cmdRules = conn.CreateCommand();
                    cmdRules.CommandText = "SELECT rules::text FROM tables.platform_rules WHERE id = 'default' LIMIT 1";
                    var rulesRaw = await cmdRules.ExecuteScalarAsync(ct) as string ?? "{}";

                    await using var cmdPlans = conn.CreateCommand();
                    cmdPlans.CommandText = "SELECT plan_date, venue, need, peak, saved FROM tables.shift_plans ORDER BY created_at DESC LIMIT 10";
                    var plans = await ReadRowsAsync(cmdPlans, ct);

                    var payload = new { rules = JsonNode.Parse(rulesRaw), plans };
                    return (JsonSerializer.Serialize(payload, JsonOpts), "Нормативы и планы", plans.Count + 1);
                }

                case "run_readonly_sql":
                {
                    var sql = args["sql"]?.GetValue<string>()?.Trim() ?? "";
                    if (!IsSafeReadOnlySql(sql, out var reason))
                    {
                        return (JsonSerializer.Serialize(new { error = reason }, JsonOpts), "SQL отклонён", 0);
                    }
                    var cleanSql = sql.TrimEnd(';');
                    if (!cleanSql.Contains("limit", StringComparison.OrdinalIgnoreCase))
                    {
                        cleanSql = $"{cleanSql} LIMIT 50";
                    }

                    await using var tx = await conn.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
                    await using (var roCmd = conn.CreateCommand())
                    {
                        roCmd.Transaction = tx;
                        roCmd.CommandText = "SET TRANSACTION READ ONLY; SET LOCAL search_path TO tables, public;";
                        await roCmd.ExecuteNonQueryAsync(ct);
                    }
                    await using var qCmd = conn.CreateCommand();
                    qCmd.Transaction = tx;
                    qCmd.CommandTimeout = 5;
                    qCmd.CommandText = cleanSql;
                    var rows = await ReadRowsAsync(qCmd, ct, maxRows: 50);
                    await tx.CommitAsync(ct);
                    return (JsonSerializer.Serialize(rows, JsonOpts), "SELECT к PostgreSQL", rows.Count);
                }

                default:
                    return ("{\"error\":\"Неизвестный инструмент\"}", toolName, 0);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Assistant tool {Tool} failed", toolName);
            return (JsonSerializer.Serialize(new { error = ex.Message }, JsonOpts), $"{toolName} (ошибка)", 0);
        }
    }

    private static bool IsSafeReadOnlySql(string sql, out string reason)
    {
        if (string.IsNullOrWhiteSpace(sql))
        {
            reason = "Пустой SQL";
            return false;
        }
        if (sql.Contains(';'))
        {
            var trimmed = sql.TrimEnd(';');
            if (trimmed.Contains(';'))
            {
                reason = "Запрещены множественные SQL-инструкции";
                return false;
            }
        }
        if (!StartsWithSelectRegex().IsMatch(sql))
        {
            reason = "Разрешены только SELECT-запросы";
            return false;
        }
        if (ForbiddenSqlRegex().IsMatch(sql))
        {
            reason = "Обнаружены запрещённые ключевые слова изменения данных";
            return false;
        }
        if (sql.Contains("pg_catalog", StringComparison.OrdinalIgnoreCase) ||
            sql.Contains("information_schema", StringComparison.OrdinalIgnoreCase))
        {
            reason = "Доступ разрешён только к прикладным таблицам схемы tables";
            return false;
        }
        reason = "";
        return true;
    }

    private static async Task<List<Dictionary<string, object?>>> ReadRowsAsync(
        System.Data.Common.DbCommand cmd,
        CancellationToken ct,
        int maxRows = 50)
    {
        var list = new List<Dictionary<string, object?>>();
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct) && list.Count < maxRows)
        {
            var row = new Dictionary<string, object?>(StringComparer.Ordinal);
            for (var i = 0; i < reader.FieldCount; i++)
            {
                var val = reader.IsDBNull(i) ? null : reader.GetValue(i);
                row[reader.GetName(i)] = val;
            }
            list.Add(row);
        }
        return list;
    }

    private async Task<AssistantChatResponse> BuildDirectDbFallbackAsync(
        string question,
        string scope,
        string? from,
        string? to,
        List<AssistantToolCallLog> toolLogs,
        CancellationToken ct)
    {
        var q = question.ToLowerInvariant();
        var (sPage, sLabel) = InferSuggestedRoute(question);

        if (q.Contains("пост") || q.Contains("персонал") || q.Contains("телефон"))
        {
            var (json, sum, cnt) = await ExecuteToolAsync("get_staff_posts", new JsonObject(), scope, from, to, ct);
            toolLogs.Add(new AssistantToolCallLog("get_staff_posts", sum, cnt));
            var arr = JsonNode.Parse(json)?.AsArray();
            if (arr is null || arr.Count == 0)
            {
                return new AssistantChatResponse("По выбранному филиалу посты персонала пока не зафиксированы в базе данных.", OllamaModel, true, false, toolLogs, "staff", "Открыть работу персонала");
            }
            var lines = arr.Select(p =>
                $"• {p?["zone_name"]} ({p?["role"]}): {(p?["present_now"]?.GetValue<bool>() == true ? "На посту" : "Пустует")}, присутствие {p?["presence_pct"]}%, инцидентов телефона: {p?["phone_incidents"]}");
            return new AssistantChatResponse($"Сводка по постам из PostgreSQL:\n{string.Join("\n", lines)}", OllamaModel, true, false, toolLogs, "staff", "Открыть работу персонала");
        }

        if (q.Contains("событ") || q.Contains("sla") || q.Contains("задерж") || q.Contains("обслуж"))
        {
            var (json, sum, cnt) = await ExecuteToolAsync("get_recent_events", new JsonObject { ["limit"] = 6 }, scope, from, to, ct);
            toolLogs.Add(new AssistantToolCallLog("get_recent_events", sum, cnt));
            var parsedEv = JsonNode.Parse(json);
            var arr = (parsedEv as JsonArray) ?? (parsedEv?["events"] as JsonArray);
            var totalEv = parsedEv?["total_events"]?.GetValue<int>() ?? arr?.Count ?? 0;
            if (arr is null || arr.Count == 0)
            {
                return new AssistantChatResponse("В базе данных нет событий по выбранному фильтру.", OllamaModel, true, false, toolLogs, "events", "Открыть события");
            }
            var lines = arr.Take(5).Select(e => $"• {e?["table_id"]}: {e?["description"]}");
            return new AssistantChatResponse($"Всего событий в PostgreSQL: {totalEv}. Последние:\n{string.Join("\n", lines)}", OllamaModel, true, false, toolLogs, "events", "Открыть события");
        }

        if (q.Contains("загруз") || q.Contains("пик") || q.Contains("гост") || q.Contains("смен") || q.Contains("официант"))
        {
            var (json, sum, cnt) = await ExecuteToolAsync("get_occupancy_metrics", new JsonObject(), scope, from, to, ct);
            toolLogs.Add(new AssistantToolCallLog("get_occupancy_metrics", sum, cnt));
            var obj = JsonNode.Parse(json);
            var snaps = obj?["snapshots"]?.AsArray();
            if (snaps is not null && snaps.Count > 0)
            {
                var lines = snaps.Select(s =>
                    $"• Филиал {s?["restaurant_id"]}: пик {s?["peak_guests"]} гостей (вместимость {s?["total_capacity"]}), среднее {s?["avg_guests"]} гостей.");
                return new AssistantChatResponse($"Показатели загрузки из PostgreSQL:\n{string.Join("\n", lines)}", OllamaModel, true, false, toolLogs, sPage ?? "occupancy", sLabel ?? "Открыть загрузку зала");
            }
        }

        var (tJson, tSum, tCnt) = await ExecuteToolAsync("get_tables_status", new JsonObject(), scope, from, to, ct);
        toolLogs.Add(new AssistantToolCallLog("get_tables_status", tSum, tCnt));
        var tArr = JsonNode.Parse(tJson)?.AsArray() ?? new JsonArray();
        var occ = tArr.Count(t => t?["is_occupied"]?.GetValue<bool>() == true);
        var dirty = tArr.Count(t => string.Equals(t?["cleaning_status"]?.GetValue<string>(), "NeedsCleaning", StringComparison.OrdinalIgnoreCase));
        var guests = tArr.Sum(t => t?["people_count"]?.GetValue<int>() ?? 0);
        return new AssistantChatResponse(
            $"Актуально из PostgreSQL ({scope}): занято {occ} из {tArr.Count} столов, гостей за столами: {guests}, требуют уборки: {dirty}.",
            OllamaModel,
            true,
            false,
            toolLogs,
            sPage ?? "tables",
            sLabel ?? "Открыть статус столов");
    }

    private static (string? Page, string? Label) InferSuggestedRoute(string question)
    {
        var q = question.ToLowerInvariant();
        if (q.Contains("пост") || q.Contains("персонал") || q.Contains("телефон"))
            return ("staff", "Открыть работу персонала");
        if (q.Contains("смен") || q.Contains("прогноз") || q.Contains("завтра") || q.Contains("официант"))
            return ("forecast", "Открыть планирование смен");
        if (q.Contains("загруз") || q.Contains("пик") || q.Contains("гост"))
            return ("occupancy", "Открыть загрузку зала");
        if (q.Contains("событ") || q.Contains("sla") || q.Contains("задерж") || q.Contains("убор"))
            return ("events", "Открыть события");
        return ("tables", "Открыть статус столов");
    }
}
