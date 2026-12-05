using System.Data;
using System.Text.Json;
using FoodVision.Tables.Infrastructure.Postgres;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodVision.Api.Services;

public sealed record RulesConfigDto(
    int Clean,
    int Approach,
    int Food,
    int Bill,
    int Phone,
    int Break,
    int Off,
    int Guests,
    int Min);

public sealed record EventReviewDto(
    string Status,
    string Note,
    string Owner,
    string Updated);

public sealed record SavedPlanDto(
    string Date,
    int Need,
    int Peak,
    string Venue,
    string Saved);

public sealed record OccupancySessionDto(
    long Id,
    string TableId,
    string RestaurantId,
    string SessionId,
    double StartedAt,
    double? EndedAt,
    int MaxPeople,
    double? FirstContactAt,
    int StaffVisitsCount,
    bool SlaViolated,
    double? CleaningDurationSeconds);

public sealed record HourlyOccupancyPointDto(
    int Hour,
    string Label,
    double AvgGuests,
    int MaxGuests,
    int OccupancyPct,
    int SamplesCount,
    bool HasData);

public sealed record DailyHourlyRowDto(
    string Date,
    string DayLabel,
    int TotalCapacity,
    IReadOnlyList<HourlyOccupancyPointDto> Hours);

public sealed record VenueMetricsSummaryDto(
    int PeakGuests,
    int TotalVisits,
    int CompletedVisits,
    double? AvgVisitSeconds,
    double? AvgFirstContactSeconds,
    double? AvgCleaningSeconds,
    int TotalApproaches,
    int SlaViolationsCount,
    bool HasPosData,
    double? AvgOrderToFoodSeconds,
    double? AvgBillToCloseSeconds);

public sealed record OccupancySnapshotRecord(
    DateTimeOffset RecordedAt,
    double VideoPositionSeconds,
    int SeatedGuests,
    int OccupiedTables,
    int TotalTables,
    int TotalCapacity);

public sealed class PlatformStateStore(IServiceScopeFactory scopeFactory, ILogger<PlatformStateStore> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static readonly RulesConfigDto DefaultRules = new(
        Clean: 5,
        Approach: 3,
        Food: 20,
        Bill: 7,
        Phone: 3,
        Break: 15,
        Off: 5,
        Guests: 12,
        Min: 2);

    public async Task EnsureInitializedAsync(CancellationToken ct = default)
    {
        try
        {
            await using var scope = scopeFactory.CreateAsyncScope();
            var db = scope.ServiceProvider.GetService<TablesDbContext>();
            if (db is null) return;

            await db.Database.ExecuteSqlRawAsync("""
                CREATE SCHEMA IF NOT EXISTS tables;

                CREATE TABLE IF NOT EXISTS tables.platform_rules (
                    id VARCHAR(50) PRIMARY KEY,
                    rules JSONB NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS tables.event_reviews (
                    event_id VARCHAR(200) PRIMARY KEY,
                    status VARCHAR(50) NOT NULL,
                    note TEXT NOT NULL DEFAULT '',
                    owner VARCHAR(200) NOT NULL DEFAULT '',
                    updated VARCHAR(100) NOT NULL DEFAULT '',
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS tables.shift_plans (
                    id SERIAL PRIMARY KEY,
                    plan_date VARCHAR(40) NOT NULL,
                    venue VARCHAR(100) NOT NULL,
                    need INT NOT NULL,
                    peak INT NOT NULL,
                    saved VARCHAR(100) NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (plan_date, venue)
                );

                CREATE TABLE IF NOT EXISTS tables.occupancy_snapshots (
                    id BIGSERIAL PRIMARY KEY,
                    restaurant_id VARCHAR(100) NOT NULL DEFAULT 'default',
                    session_id VARCHAR(100) NOT NULL DEFAULT 'live-stream',
                    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    video_position_seconds REAL NOT NULL DEFAULT 0,
                    seated_guests INT NOT NULL DEFAULT 0,
                    occupied_tables INT NOT NULL DEFAULT 0,
                    total_tables INT NOT NULL DEFAULT 0,
                    total_capacity INT NOT NULL DEFAULT 0
                );

                CREATE INDEX IF NOT EXISTS ix_occupancy_snapshots_rest_time
                    ON tables.occupancy_snapshots (restaurant_id, recorded_at DESC);
                """, ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not initialize platform tables");
        }
    }

    public async Task<RulesConfigDto> GetRulesAsync(CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return DefaultRules;

        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT rules::text FROM tables.platform_rules WHERE id = 'default' LIMIT 1";
        var raw = await cmd.ExecuteScalarAsync(ct) as string;
        if (string.IsNullOrWhiteSpace(raw)) return DefaultRules;
        return JsonSerializer.Deserialize<RulesConfigDto>(raw, JsonOptions) ?? DefaultRules;
    }

    public async Task<RulesConfigDto> SaveRulesAsync(RulesConfigDto rules, CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return rules;

        var json = JsonSerializer.Serialize(rules, JsonOptions);
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO tables.platform_rules (id, rules, updated_at)
            VALUES ('default', {0}::jsonb, NOW())
            ON CONFLICT (id) DO UPDATE SET rules = EXCLUDED.rules, updated_at = NOW();
            """, [json], ct);
        return rules;
    }

    public async Task<Dictionary<string, EventReviewDto>> GetReviewsAsync(CancellationToken ct = default)
    {
        var map = new Dictionary<string, EventReviewDto>(StringComparer.Ordinal);
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return map;

        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT event_id, status, note, owner, updated FROM tables.event_reviews";
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            map[reader.GetString(0)] = new EventReviewDto(
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4));
        }
        return map;
    }

    public async Task<Dictionary<string, EventReviewDto>> SaveReviewAsync(
        string eventId,
        EventReviewDto review,
        CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is not null)
        {
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO tables.event_reviews (event_id, status, note, owner, updated, updated_at)
                VALUES ({0}, {1}, {2}, {3}, {4}, NOW())
                ON CONFLICT (event_id) DO UPDATE SET
                    status = EXCLUDED.status,
                    note = EXCLUDED.note,
                    owner = EXCLUDED.owner,
                    updated = EXCLUDED.updated,
                    updated_at = NOW();
                """, [eventId, review.Status, review.Note, review.Owner, review.Updated], ct);
        }
        return await GetReviewsAsync(ct);
    }

    public async Task<List<SavedPlanDto>> GetPlansAsync(CancellationToken ct = default)
    {
        var list = new List<SavedPlanDto>();
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return list;

        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

        await using var cmd = conn.CreateCommand();
        cmd.CommandText = "SELECT plan_date, need, peak, venue, saved FROM tables.shift_plans ORDER BY created_at DESC LIMIT 20";
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            list.Add(new SavedPlanDto(
                reader.GetString(0),
                reader.GetInt32(1),
                reader.GetInt32(2),
                reader.GetString(3),
                reader.GetString(4)));
        }
        return list;
    }

    public async Task<List<SavedPlanDto>> SavePlanAsync(SavedPlanDto plan, CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is not null)
        {
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO tables.shift_plans (plan_date, venue, need, peak, saved, created_at)
                VALUES ({0}, {1}, {2}, {3}, {4}, NOW())
                ON CONFLICT (plan_date, venue) DO UPDATE SET
                    need = EXCLUDED.need,
                    peak = EXCLUDED.peak,
                    saved = EXCLUDED.saved,
                    created_at = NOW();
                """, [plan.Date, plan.Venue, plan.Need, plan.Peak, plan.Saved], ct);
        }
        return await GetPlansAsync(ct);
    }

    public async Task<List<OccupancySessionDto>> GetOccupancySessionsAsync(
        string? sessionId = null,
        CancellationToken ct = default)
    {
        var list = new List<OccupancySessionDto>();
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return list;

        try
        {
            var conn = db.Database.GetDbConnection();
            if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT id, table_id,
                       COALESCE(restaurant_id, 'default'),
                       COALESCE(session_id, 'live-stream'),
                       started_at, ended_at, max_people,
                       first_contact_at, staff_visits_count, sla_violated, cleaning_duration_seconds
                FROM tables.occupancy_sessions
                WHERE (@sessionId IS NULL OR session_id = @sessionId)
                ORDER BY id DESC
                LIMIT 100
                """;
            var param = new NpgsqlParameter("sessionId", (object?)sessionId ?? DBNull.Value);
            cmd.Parameters.Add(param);

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                list.Add(new OccupancySessionDto(
                    reader.GetInt64(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetDouble(4),
                    reader.IsDBNull(5) ? null : reader.GetDouble(5),
                    reader.GetInt32(6),
                    reader.IsDBNull(7) ? null : reader.GetDouble(7),
                    reader.GetInt32(8),
                    reader.GetBoolean(9),
                    reader.IsDBNull(10) ? null : reader.GetDouble(10)));
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "occupancy_sessions query skipped (table may not be initialized yet)");
        }

        return list;
    }

    public async Task<List<OccupancySnapshotRecord>> GetOccupancySnapshotsAsync(
        string restaurantId,
        DateTimeOffset fromUtc,
        DateTimeOffset toUtc,
        CancellationToken ct = default)
    {
        var list = new List<OccupancySnapshotRecord>();
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return list;

        try
        {
            var conn = db.Database.GetDbConnection();
            if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT recorded_at, video_position_seconds, seated_guests, occupied_tables, total_tables, total_capacity
                FROM tables.occupancy_snapshots
                WHERE restaurant_id = @restaurantId
                  AND recorded_at >= @fromUtc
                  AND recorded_at <= @toUtc
                ORDER BY recorded_at ASC
                LIMIT 50000
                """;
            cmd.Parameters.Add(new NpgsqlParameter("restaurantId", restaurantId));
            cmd.Parameters.Add(new NpgsqlParameter("fromUtc", fromUtc));
            cmd.Parameters.Add(new NpgsqlParameter("toUtc", toUtc));

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var recordedAt = reader.GetFieldValue<DateTimeOffset>(0);
                list.Add(new OccupancySnapshotRecord(
                    recordedAt,
                    reader.GetDouble(1),
                    reader.GetInt32(2),
                    reader.GetInt32(3),
                    reader.GetInt32(4),
                    reader.GetInt32(5)));
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "occupancy_snapshots query skipped");
        }

        return list;
    }
}
