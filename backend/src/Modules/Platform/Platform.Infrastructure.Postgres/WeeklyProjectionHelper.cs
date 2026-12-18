using System.Data;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodVision.Tables.Infrastructure.Postgres;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodVision.Api.Services;

public sealed record TimelinePointSample(
    double Time,
    int SeatedGuests,
    int StandingGuests,
    int TotalGuests,
    int OccupiedTables,
    int TotalTables);

public sealed class StaticDemoRepository(
    IServiceScopeFactory scopeFactory,
    ILogger<StaticDemoRepository> logger,
    IConfiguration configuration)
{
    private readonly object _cacheLock = new();
    private DateTime _cachedWriteTimeUtc = DateTime.MinValue;
    private JsonNode? _cachedRoot;
    private Dictionary<string, List<TimelinePointSample>> _cachedTimelines = new(StringComparer.OrdinalIgnoreCase);

    private static string ResolveStaticJsonPath()
    {
        var candidates = new[]
        {
            "/app/demo/static-platform-data.json",
            Path.Combine(AppContext.BaseDirectory, "demo", "static-platform-data.json"),
            Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "..", "frontend", "public", "demo", "static-platform-data.json")),
        };
        return candidates.FirstOrDefault(File.Exists) ?? candidates[0];
    }

    public JsonNode? GetStaticRoot()
    {
        if (!configuration.GetValue<bool>("Demo:Enabled")) return null;
        var path = ResolveStaticJsonPath();
        if (!File.Exists(path)) return null;
        var mtime = File.GetLastWriteTimeUtc(path);
        lock (_cacheLock)
        {
            if (_cachedRoot is not null && mtime == _cachedWriteTimeUtc)
                return _cachedRoot;
            try
            {
                var raw = File.ReadAllText(path);
                var parsed = JsonNode.Parse(raw);
                if (parsed is null) return null;
                _cachedRoot = parsed;
                _cachedWriteTimeUtc = mtime;
                _cachedTimelines = ParseTimelines(parsed);
                return _cachedRoot;
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Could not parse static-platform-data.json at {Path}", path);
                return null;
            }
        }
    }

    public IReadOnlyList<TimelinePointSample> GetTimeline(string venueId)
    {
        if (GetStaticRoot() is null) return [];
        lock (_cacheLock)
        {
            return _cachedTimelines.TryGetValue(venueId, out var list) ? list : [];
        }
    }

    private static Dictionary<string, List<TimelinePointSample>> ParseTimelines(JsonNode root)
    {
        var map = new Dictionary<string, List<TimelinePointSample>>(StringComparer.OrdinalIgnoreCase);
        if (root["timelines"] is not JsonObject tlObj) return map;

        foreach (var kv in tlObj)
        {
            if (kv.Value is not JsonArray arr) continue;
            var pts = new List<TimelinePointSample>(arr.Count);
            foreach (var item in arr)
            {
                if (item is null) continue;
                var time = item["time"]?.GetValue<double>() ?? 0.0;
                var seated = item["seated_guests"]?.GetValue<int>() ?? 0;
                var standing = item["standing_guests"]?.GetValue<int>() ?? 0;
                var total = item["total_guests"]?.GetValue<int>() ?? (seated + standing);
                var tablesArr = item["tables"] as JsonArray;
                var totalTables = tablesArr?.Count ?? 0;
                var occTables = 0;
                if (tablesArr is not null)
                {
                    foreach (var t in tablesArr)
                    {
                        if ((t?["count"]?.GetValue<int>() ?? 0) > 0 ||
                            string.Equals(t?["state"]?.GetValue<string>(), "occupied", StringComparison.OrdinalIgnoreCase))
                        {
                            occTables++;
                        }
                    }
                }
                pts.Add(new TimelinePointSample(time, seated, standing, total, occTables, totalTables));
            }
            map[kv.Key] = pts;
        }
        return map;
    }

    /// <summary>
    /// Combines real PostgreSQL snapshots with looped-video timeline projection so every day and
    /// hour in the selected 7-day rolling window [fromDate .. toDate] reflects real CV detections.
    /// </summary>
    public List<OccupancySnapshotRecord> ProjectLoopedSnapshotsForWindow(
        string venueId,
        DateOnly fromDate,
        DateOnly toDate,
        TimeSpan offset,
        int totalCapacity,
        int totalTables,
        IReadOnlyList<OccupancySnapshotRecord> existingDbSnapshots)
    {
        var timeline = GetTimeline(venueId);
        var result = new List<OccupancySnapshotRecord>(existingDbSnapshots);
        if (timeline.Count == 0) return result;

        var existingByDayHour = existingDbSnapshots
            .GroupBy(s =>
            {
                var local = s.RecordedAt.ToOffset(offset);
                return (Date: DateOnly.FromDateTime(local.Date), local.Hour);
            })
            .ToDictionary(g => g.Key, g => g.Count());

        var cap = Math.Max(1, totalCapacity);
        var tblCount = Math.Max(1, totalTables > 0 ? totalTables : timeline[0].TotalTables);

        for (var day = fromDate; day <= toDate; day = day.AddDays(1))
        {
            var daySeed = day.DayNumber;
            for (var hour = 10; hour <= 22; hour++)
            {
                if (existingByDayHour.TryGetValue((day, hour), out var existingCount) && existingCount >= 2)
                    continue;

                // Loop through real CV timeline slices based on hour-of-day and day-of-week
                // so peak lunch/evening hours pull from denser video segments while quiet hours sample full loop.
                var isPeakHour = hour is 12 or 13 or 14 or 18 or 19 or 20 or 21;
                var startIdx = isPeakHour
                    ? Math.Min(timeline.Count - 1, (int)(timeline.Count * 0.35) + ((daySeed + hour) % Math.Max(1, timeline.Count / 4)))
                    : (daySeed * 5 + hour * 3) % timeline.Count;
                var samplesInHour = 10;
                var stride = Math.Max(1, timeline.Count / samplesInHour);

                for (var s = 0; s < samplesInHour; s++)
                {
                    var idx = (startIdx + s * stride) % timeline.Count;
                    var pt = timeline[idx];
                    var localDt = day.ToDateTime(new TimeOnly(hour, Math.Min(59, s * 5 + 2), 0));
                    var recordedUtc = new DateTimeOffset(localDt, offset).ToUniversalTime();
                    var seated = Math.Min(cap, pt.SeatedGuests);
                    var standing = pt.StandingGuests;
                    var total = seated + standing;
                    result.Add(new OccupancySnapshotRecord(
                        recordedUtc,
                        pt.Time,
                        total,
                        Math.Min(tblCount, pt.OccupiedTables),
                        tblCount,
                        cap,
                        standing,
                        total,
                        $"{venueId}-hall-01"));
                }
            }
        }

        return result.OrderBy(x => x.RecordedAt).ToList();
    }

    public async Task SeedDatabaseFromStaticIfNeededAsync(CancellationToken ct = default)
    {
        var root = GetStaticRoot();
        if (root?["overview"]?["venues"] is not JsonArray venuesArr) return;

        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return;

        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        foreach (var vNode in venuesArr)
        {
            if (vNode is null) continue;
            var venueId = vNode["id"]?.GetValue<string>();
            if (string.IsNullOrWhiteSpace(venueId)) continue;
            var sessionId = $"{venueId}-hall-01";

            // Seed table_session_states when missing for current zones (e.g. pat switched to sample_video_1)
            if (vNode["tableStates"] is JsonArray tsArr && tsArr.Count > 0)
            {
                await using var cntCmd = conn.CreateCommand();
                cntCmd.CommandText = "SELECT COUNT(*) FROM tables.table_session_states WHERE session_id = @sid";
                cntCmd.Parameters.Add(new NpgsqlParameter("sid", sessionId));
                var existingStates = Convert.ToInt64(await cntCmd.ExecuteScalarAsync(ct));

                if (existingStates == 0 || (venueId == "pat" && existingStates < tsArr.Count))
                {
                    if (venueId == "pat")
                    {
                        await db.Database.ExecuteSqlRawAsync(
                            "DELETE FROM tables.table_session_states WHERE session_id = {0};", [sessionId], ct);
                    }
                    foreach (var t in tsArr)
                    {
                        if (t is null) continue;
                        var tableId = t["tableId"]?.GetValue<string>() ?? "T-01";
                        var hasPeople = t["hasPeople"]?.GetValue<bool>() ?? false;
                        var ppl = t["peopleCount"]?.GetValue<int>() ?? 0;
                        var hasBel = t["hasBelongings"]?.GetValue<bool>() ?? false;
                        var isOcc = t["isOccupied"]?.GetValue<bool>() ?? false;
                        var cleanSt = t["cleaningStatus"]?.GetValue<string>() ?? "Ready";
                        var vPos = t["lastVideoPositionSeconds"]?.GetValue<double>() ?? 0.0;
                        var wasUsed = t["wasUsedInSession"]?.GetValue<bool>() ?? false;

                        await db.Database.ExecuteSqlRawAsync("""
                            INSERT INTO tables.table_session_states
                            (session_id, table_id, restaurant_id, has_people, people_count, has_belongings, has_open_orders,
                             is_occupied, cleaning_status, video_freshness, orders_freshness, last_video_position_seconds,
                             last_video_observation_time, was_used_in_session, version, updated_at, handled_action_ids)
                            VALUES ({0}, {1}, {2}, {3}, {4}, {5}, false, {6}, {7}, 'Fresh', 'NoData', {8}, NOW(), {9}, 1, NOW(), '[]')
                            ON CONFLICT (session_id, table_id) DO NOTHING;
                            """,
                            [sessionId, tableId, venueId, hasPeople, ppl, hasBel, isOcc, cleanSt, vPos, wasUsed], ct);
                    }
                }
            }

            // Seed staff_post_stats from latest real CV run when missing or incomplete
            var spArr = vNode["staffPosts"] as JsonArray;
            if (spArr is null || spArr.Count == 0)
            {
                spArr = vNode["camera"]?["latestStatus"]?["staff_posts"] as JsonArray;
            }
            if (spArr is not null && spArr.Count > 0)
            {
                foreach (var sp in spArr)
                {
                    if (sp is null) continue;
                    var zname = sp["zoneName"]?.GetValue<string>() ?? "POST-01";
                    var ztype = sp["zoneType"]?.GetValue<string>() ?? "staff_post";
                    var role = sp["role"]?.GetValue<string>() ?? "Персонал";
                    var presentNow = sp["presentNow"]?.GetValue<bool>() ?? false;
                    var pct = (float)(sp["presencePct"]?.GetValue<double>() ?? 0.0);
                    var presSec = (float)(sp["presentSeconds"]?.GetValue<double>() ?? 0.0);
                    var absSec = (float)(sp["absentSeconds"]?.GetValue<double>() ?? 0.0);
                    var phSec = (float)(sp["phoneSeconds"]?.GetValue<double>() ?? 0.0);
                    var phInc = sp["phoneIncidents"]?.GetValue<int>() ?? 0;
                    var incCnt = sp["incidentsCount"]?.GetValue<int>() ?? 0;

                    await db.Database.ExecuteSqlRawAsync("""
                        INSERT INTO tables.staff_post_stats
                        (session_id, zone_name, restaurant_id, zone_type, role, present_now, presence_pct,
                         present_seconds, absent_seconds, phone_seconds, phone_incidents, incidents_count, updated_at)
                        VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9}, {10}, {11}, NOW())
                        ON CONFLICT (session_id, zone_name) DO UPDATE SET
                            presence_pct = GREATEST(tables.staff_post_stats.presence_pct, EXCLUDED.presence_pct),
                            present_seconds = GREATEST(tables.staff_post_stats.present_seconds, EXCLUDED.present_seconds),
                            absent_seconds = CASE
                                WHEN EXCLUDED.present_seconds > tables.staff_post_stats.present_seconds THEN EXCLUDED.absent_seconds
                                ELSE tables.staff_post_stats.absent_seconds
                            END,
                            updated_at = NOW();
                        """,
                        [sessionId, zname, venueId, ztype, role, presentNow, pct, presSec, absSec, phSec, phInc, incCnt], ct);
                }
            }

            // Seed table_events if empty for session
            if (vNode["events"] is JsonArray evArr && evArr.Count > 0)
            {
                await using var evCntCmd = conn.CreateCommand();
                evCntCmd.CommandText = "SELECT COUNT(*) FROM tables.table_events WHERE session_id = @sid";
                evCntCmd.Parameters.Add(new NpgsqlParameter("sid", sessionId));
                var evCount = Convert.ToInt64(await evCntCmd.ExecuteScalarAsync(ct));
                if (evCount == 0)
                {
                    foreach (var ev in evArr.Take(50))
                    {
                        if (ev is null) continue;
                        var idStr = ev["id"]?.GetValue<string>();
                        if (!Guid.TryParse(idStr, out var evGuid)) evGuid = Guid.NewGuid();
                        var tableId = ev["tableId"]?.GetValue<string>() ?? "T-01";
                        var evType = ev["eventType"]?.GetValue<string>() ?? "OccupancyChanged";
                        var source = ev["source"]?.GetValue<string>() ?? "VideoAnalytics";
                        var vPos = ev["videoPositionSeconds"]?.GetValue<double>() ?? 0.0;
                        var desc = ev["description"]?.GetValue<string>() ?? "";
                        var clipUrl = ev["clipUrl"]?.GetValue<string>();
                        var ver = ev["version"]?.GetValue<long>() ?? 1L;
                        var ts = DateTimeOffset.UtcNow.AddSeconds(-Math.Max(0, 60 - vPos));

                        await using var insEv = conn.CreateCommand();
                        insEv.CommandText = """
                            INSERT INTO tables.table_events
                            (id, session_id, table_id, event_type, source, video_position_seconds, timestamp, description, action_id, version, created_at, clip_url)
                            VALUES (@id, @sid, @tid, @et, @src, @vpos, @ts, @descr, NULL, @ver, @ts, @clip)
                            ON CONFLICT (id) DO NOTHING;
                            """;
                        insEv.Parameters.Add(new NpgsqlParameter("id", evGuid));
                        insEv.Parameters.Add(new NpgsqlParameter("sid", sessionId));
                        insEv.Parameters.Add(new NpgsqlParameter("tid", tableId));
                        insEv.Parameters.Add(new NpgsqlParameter("et", evType));
                        insEv.Parameters.Add(new NpgsqlParameter("src", source));
                        insEv.Parameters.Add(new NpgsqlParameter("vpos", vPos));
                        insEv.Parameters.Add(new NpgsqlParameter("ts", ts));
                        insEv.Parameters.Add(new NpgsqlParameter("descr", desc));
                        insEv.Parameters.Add(new NpgsqlParameter("ver", ver));
                        insEv.Parameters.Add(new NpgsqlParameter("clip", (object?)clipUrl ?? DBNull.Value));
                        await insEv.ExecuteNonQueryAsync(ct);
                    }
                }
            }

            // Seed occupancy_sessions if empty for session
            if (vNode["occupancySessions"] is JsonArray sessArr && sessArr.Count > 0)
            {
                await using var sessCntCmd = conn.CreateCommand();
                sessCntCmd.CommandText = "SELECT COUNT(*) FROM tables.occupancy_sessions WHERE session_id = @sid";
                sessCntCmd.Parameters.Add(new NpgsqlParameter("sid", sessionId));
                var sCount = Convert.ToInt64(await sessCntCmd.ExecuteScalarAsync(ct));
                if (sCount == 0)
                {
                    foreach (var s in sessArr)
                    {
                        if (s is null) continue;
                        var tableId = s["tableId"]?.GetValue<string>() ?? "T-01";
                        var startedAt = (float)(s["startedAt"]?.GetValue<double>() ?? 0.0);
                        float? endedAt = s["endedAt"] is not null ? (float)s["endedAt"]!.GetValue<double>() : null;
                        var maxPpl = s["maxPeople"]?.GetValue<int>() ?? 1;
                        float? fc = s["firstContactAt"] is not null ? (float)s["firstContactAt"]!.GetValue<double>() : null;
                        var visits = s["staffVisitsCount"]?.GetValue<int>() ?? 0;
                        var sla = s["slaViolated"]?.GetValue<bool>() ?? false;
                        float? cleanDur = s["cleaningDurationSeconds"] is not null ? (float)s["cleaningDurationSeconds"]!.GetValue<double>() : null;

                        await using var insSess = conn.CreateCommand();
                        insSess.CommandText = """
                            INSERT INTO tables.occupancy_sessions
                            (table_id, started_at, ended_at, max_people, first_contact_at, staff_visits_count, sla_violated, cleaning_duration_seconds, restaurant_id, session_id)
                            VALUES (@tid, @st, @en, @mp, @fc, @sv, @sla, @cd, @rid, @sid);
                            """;
                        insSess.Parameters.Add(new NpgsqlParameter("tid", tableId));
                        insSess.Parameters.Add(new NpgsqlParameter("st", startedAt));
                        insSess.Parameters.Add(new NpgsqlParameter("en", (object?)endedAt ?? DBNull.Value));
                        insSess.Parameters.Add(new NpgsqlParameter("mp", maxPpl));
                        insSess.Parameters.Add(new NpgsqlParameter("fc", (object?)fc ?? DBNull.Value));
                        insSess.Parameters.Add(new NpgsqlParameter("sv", visits));
                        insSess.Parameters.Add(new NpgsqlParameter("sla", sla));
                        insSess.Parameters.Add(new NpgsqlParameter("cd", (object?)cleanDur ?? DBNull.Value));
                        insSess.Parameters.Add(new NpgsqlParameter("rid", venueId));
                        insSess.Parameters.Add(new NpgsqlParameter("sid", sessionId));
                        await insSess.ExecuteNonQueryAsync(ct);
                    }
                }
            }

            // Seed 7-day looped occupancy_snapshots when fewer than 30 snapshots exist for this venue in the last 7 days
            var weekStart = new DateTimeOffset(today.AddDays(-6).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
            await using var snapCntCmd = conn.CreateCommand();
            snapCntCmd.CommandText = "SELECT COUNT(*) FROM tables.occupancy_snapshots WHERE restaurant_id = @rid AND recorded_at >= @ws";
            snapCntCmd.Parameters.Add(new NpgsqlParameter("rid", venueId));
            snapCntCmd.Parameters.Add(new NpgsqlParameter("ws", weekStart));
            var snapCount = Convert.ToInt64(await snapCntCmd.ExecuteScalarAsync(ct));
            if (snapCount < 30)
            {
                var projected = ProjectLoopedSnapshotsForWindow(
                    venueId,
                    today.AddDays(-6),
                    today,
                    TimeSpan.Zero,
                    totalCapacity: 16,
                    totalTables: 6,
                    existingDbSnapshots: []);

                foreach (var rec in projected)
                {
                    await db.Database.ExecuteSqlRawAsync("""
                        INSERT INTO tables.occupancy_snapshots
                        (restaurant_id, session_id, recorded_at, video_position_seconds, seated_guests, occupied_tables,
                         total_tables, total_capacity, standing_guests, total_guests)
                        VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9});
                        """,
                        [venueId, rec.SessionId, rec.RecordedAt, (float)rec.VideoPositionSeconds,
                         rec.SeatedGuests - rec.StandingGuests, rec.OccupiedTables, rec.TotalTables,
                         rec.TotalCapacity, rec.StandingGuests, rec.TotalGuests], ct);
                }
            }
        }
    }
}
