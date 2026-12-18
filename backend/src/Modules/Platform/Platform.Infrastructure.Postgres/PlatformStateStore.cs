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

public sealed record NotificationSettingsDto(
    bool Enabled,
    bool NotifySlaOverdue,
    bool NotifyCleaningOverdue,
    bool NotifyStaffIncidents,
    string TelegramBotToken,
    string TelegramChatId,
    string WebhookUrl);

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

public sealed record SavedReportDto(
    string Id,
    string Name,
    string Venue,
    string Period,
    string Created,
    JsonElement Sheets);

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
    int SlaViolationsCount);

public sealed record OccupancySnapshotRecord(
    DateTimeOffset RecordedAt,
    double VideoPositionSeconds,
    int SeatedGuests,
    int OccupiedTables,
    int TotalTables,
    int TotalCapacity,
    int StandingGuests = 0,
    int TotalGuests = 0,
    string SessionId = "live-stream");

public sealed record CameraConfigDto(
    string Id,
    string VenueId,
    string CameraId,
    string Code,
    string Name,
    string VenueName,
    string SourceType,
    string StreamUrl,
    string VideoFilename,
    bool IsActive);

public sealed record StaffPostStatDto(
    string SessionId,
    string ZoneName,
    string RestaurantId,
    string ZoneType,
    string Role,
    bool PresentNow,
    double PresencePct,
    double PresentSeconds,
    double AbsentSeconds,
    double PhoneSeconds,
    int PhoneIncidents,
    int IncidentsCount,
    DateTimeOffset UpdatedAt);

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

    public static readonly NotificationSettingsDto DefaultNotificationSettings = new(
        Enabled: false,
        NotifySlaOverdue: true,
        NotifyCleaningOverdue: true,
        NotifyStaffIncidents: true,
        TelegramBotToken: "",
        TelegramChatId: "",
        WebhookUrl: "");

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

                CREATE TABLE IF NOT EXISTS tables.saved_reports (
                    id VARCHAR(100) PRIMARY KEY,
                    name VARCHAR(300) NOT NULL,
                    venue VARCHAR(200) NOT NULL,
                    period VARCHAR(300) NOT NULL,
                    created VARCHAR(100) NOT NULL,
                    sheets JSONB NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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

                ALTER TABLE tables.table_events
                    ADD COLUMN IF NOT EXISTS clip_url TEXT NULL;

                CREATE TABLE IF NOT EXISTS tables.notification_settings (
                    id VARCHAR(50) PRIMARY KEY,
                    settings JSONB NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                ALTER TABLE tables.table_zones
                    ADD COLUMN IF NOT EXISTS zone_type VARCHAR(50) NOT NULL DEFAULT 'table';
                ALTER TABLE tables.table_zones
                    ADD COLUMN IF NOT EXISTS role VARCHAR(100) NULL;
                ALTER TABLE tables.table_zones
                    ADD COLUMN IF NOT EXISTS camera_id VARCHAR(100) NULL;

                ALTER TABLE tables.occupancy_snapshots
                    ADD COLUMN IF NOT EXISTS standing_guests INT NOT NULL DEFAULT 0;
                ALTER TABLE tables.occupancy_snapshots
                    ADD COLUMN IF NOT EXISTS total_guests INT NOT NULL DEFAULT 0;

                CREATE TABLE IF NOT EXISTS tables.cameras (
                    id VARCHAR(150) PRIMARY KEY,
                    venue_id VARCHAR(100) NOT NULL,
                    camera_id VARCHAR(100) NOT NULL,
                    code VARCHAR(50) NOT NULL,
                    name VARCHAR(150) NOT NULL,
                    venue_name VARCHAR(150) NOT NULL DEFAULT '',
                    source_type VARCHAR(30) NOT NULL DEFAULT 'mp4',
                    stream_url TEXT NOT NULL DEFAULT '',
                    video_filename VARCHAR(255) NOT NULL DEFAULT '',
                    is_active BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (venue_id, camera_id)
                );

                INSERT INTO tables.cameras (id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active)
                SELECT 'pat:hall-01', 'pat', 'hall-01', 'CAM 01', 'Основной зал', 'На Патриарших', 'mp4', '', 'sample_video_1.mp4', true
                WHERE NOT EXISTS (SELECT 1 FROM tables.cameras);

                INSERT INTO tables.cameras (id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active)
                SELECT 'pok:hall-01', 'pok', 'hall-01', 'CAM 01', 'Основной зал', 'На Покровке', 'mp4', '', 'cctv_restaurant_demo.mp4', true
                WHERE NOT EXISTS (SELECT 1 FROM tables.cameras WHERE id = 'pok:hall-01')
                  AND (SELECT COUNT(*) FROM tables.cameras) <= 1;

                CREATE TABLE IF NOT EXISTS tables.staff_post_stats (
                    session_id VARCHAR(100) NOT NULL,
                    zone_name VARCHAR(100) NOT NULL,
                    restaurant_id VARCHAR(100) NOT NULL DEFAULT 'default',
                    zone_type VARCHAR(50) NOT NULL DEFAULT 'staff_post',
                    role VARCHAR(100) NOT NULL DEFAULT 'Персонал',
                    present_now BOOLEAN NOT NULL DEFAULT FALSE,
                    presence_pct REAL NOT NULL DEFAULT 0,
                    present_seconds REAL NOT NULL DEFAULT 0,
                    absent_seconds REAL NOT NULL DEFAULT 0,
                    phone_seconds REAL NOT NULL DEFAULT 0,
                    phone_incidents INT NOT NULL DEFAULT 0,
                    incidents_count INT NOT NULL DEFAULT 0,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (session_id, zone_name)
                );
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

    public async Task<NotificationSettingsDto> GetNotificationSettingsAsync(CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return DefaultNotificationSettings;

        try
        {
            var conn = db.Database.GetDbConnection();
            if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT settings::text FROM tables.notification_settings WHERE id = 'default' LIMIT 1";
            var raw = await cmd.ExecuteScalarAsync(ct) as string;
            if (string.IsNullOrWhiteSpace(raw)) return DefaultNotificationSettings;
            return JsonSerializer.Deserialize<NotificationSettingsDto>(raw, JsonOptions) ?? DefaultNotificationSettings;
        }
        catch
        {
            return DefaultNotificationSettings;
        }
    }

    public async Task<NotificationSettingsDto> SaveNotificationSettingsAsync(
        NotificationSettingsDto settings,
        CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return settings;

        var json = JsonSerializer.Serialize(settings, JsonOptions);
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO tables.notification_settings (id, settings, updated_at)
            VALUES ('default', {0}::jsonb, NOW())
            ON CONFLICT (id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW();
            """, [json], ct);
        return settings;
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

    public async Task<List<SavedReportDto>> GetReportsAsync(CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return [];
        var reports = new List<SavedReportDto>();
        await using var cmd = db.Database.GetDbConnection().CreateCommand();
        cmd.CommandText = "SELECT id, name, venue, period, created, sheets FROM tables.saved_reports ORDER BY created_at DESC LIMIT 10";
        if (cmd.Connection!.State != ConnectionState.Open) await cmd.Connection.OpenAsync(ct);
        await using var reader = await cmd.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            reports.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), JsonDocument.Parse(reader.GetString(5)).RootElement.Clone()));
        return reports;
    }

    public async Task<List<SavedReportDto>> SaveReportAsync(SavedReportDto report, CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) throw new InvalidOperationException("Database is not configured.");
        var sheetsJson = report.Sheets.GetRawText();
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO tables.saved_reports (id, name, venue, period, created, sheets)
            VALUES ({0}, {1}, {2}, {3}, {4}, {5}::jsonb)
            ON CONFLICT (id) DO NOTHING
            """, [report.Id, report.Name, report.Venue, report.Period, report.Created, sheetsJson], ct);
        await db.Database.ExecuteSqlRawAsync("""
            DELETE FROM tables.saved_reports WHERE id NOT IN
            (SELECT id FROM tables.saved_reports ORDER BY created_at DESC LIMIT 10)
            """, ct);
        return await GetReportsAsync(ct);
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
                SELECT recorded_at, video_position_seconds, seated_guests, occupied_tables,
                       total_tables, total_capacity,
                       COALESCE(standing_guests, 0),
                       CASE WHEN COALESCE(total_guests, 0) > 0 THEN total_guests ELSE seated_guests + COALESCE(standing_guests, 0) END,
                       COALESCE(session_id, 'live-stream')
                FROM tables.occupancy_snapshots
                WHERE (@restaurantId = 'all' OR restaurant_id = @restaurantId)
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
                    reader.GetInt32(5),
                    reader.GetInt32(6),
                    reader.GetInt32(7),
                    reader.GetString(8)));
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "occupancy_snapshots query skipped");
        }

        return list;
    }

    public async Task<List<CameraConfigDto>> GetCamerasAsync(string? venueId = null, CancellationToken ct = default)
    {
        var list = new List<CameraConfigDto>();
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return list;

        try
        {
            var conn = db.Database.GetDbConnection();
            if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active
                FROM tables.cameras
                WHERE is_active = TRUE
                  AND (@venueId IS NULL OR venue_id = @venueId)
                ORDER BY venue_id, camera_id
                """;
            cmd.Parameters.Add(new NpgsqlParameter("venueId", (object?)venueId ?? DBNull.Value));

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                list.Add(new CameraConfigDto(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.GetString(5),
                    reader.GetString(6),
                    reader.GetString(7),
                    reader.GetString(8),
                    reader.GetBoolean(9)));
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "cameras query skipped");
        }
        return list;
    }

    public async Task<CameraConfigDto> UpsertCameraAsync(CameraConfigDto cam, CancellationToken ct = default)
    {
        var id = $"{cam.VenueId.Trim()}:{cam.CameraId.Trim()}";
        var normalized = cam with { Id = id };

        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is not null)
        {
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO tables.cameras (id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active, created_at, updated_at)
                VALUES ({0}, {1}, {2}, {3}, {4}, {5}, {6}, {7}, {8}, {9}, NOW(), NOW())
                ON CONFLICT (id) DO UPDATE SET
                    code = EXCLUDED.code,
                    name = EXCLUDED.name,
                    venue_name = EXCLUDED.venue_name,
                    source_type = EXCLUDED.source_type,
                    stream_url = EXCLUDED.stream_url,
                    video_filename = EXCLUDED.video_filename,
                    is_active = EXCLUDED.is_active,
                    updated_at = NOW();
                """,
                [
                    normalized.Id,
                    normalized.VenueId,
                    normalized.CameraId,
                    normalized.Code,
                    normalized.Name,
                    normalized.VenueName,
                    normalized.SourceType,
                    normalized.StreamUrl,
                    normalized.VideoFilename,
                    normalized.IsActive,
                ],
                ct);
        }
        return normalized;
    }

    public async Task<bool> DeleteCameraAsync(string venueId, string cameraId, CancellationToken ct = default)
    {
        var id = $"{venueId.Trim()}:{cameraId.Trim()}";
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return false;
        var affected = await db.Database.ExecuteSqlRawAsync(
            "DELETE FROM tables.cameras WHERE id = {0};", [id], ct);
        return affected > 0;
    }

    public async Task<List<StaffPostStatDto>> GetStaffPostStatsAsync(string restaurantId, CancellationToken ct = default)
    {
        var list = new List<StaffPostStatDto>();
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetService<TablesDbContext>();
        if (db is null) return list;

        try
        {
            var conn = db.Database.GetDbConnection();
            if (conn.State != ConnectionState.Open) await conn.OpenAsync(ct);

            await using var cmd = conn.CreateCommand();
            cmd.CommandText = """
                SELECT session_id, zone_name, restaurant_id, zone_type, role,
                       present_now, presence_pct, present_seconds, absent_seconds,
                       phone_seconds, phone_incidents, incidents_count, updated_at
                FROM tables.staff_post_stats
                WHERE (@restaurantId = 'all' OR restaurant_id = @restaurantId)
                ORDER BY zone_type, zone_name
                """;
            cmd.Parameters.Add(new NpgsqlParameter("restaurantId", restaurantId));

            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                list.Add(new StaffPostStatDto(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.GetBoolean(5),
                    reader.GetDouble(6),
                    reader.GetDouble(7),
                    reader.GetDouble(8),
                    reader.GetDouble(9),
                    reader.GetInt32(10),
                    reader.GetInt32(11),
                    reader.GetFieldValue<DateTimeOffset>(12)));
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "staff_post_stats query skipped");
        }
        return list;
    }
}
