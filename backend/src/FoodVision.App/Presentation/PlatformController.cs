using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using FoodVision.Api.Services;
using FoodVision.Orders.Application.DTOs;
using FoodVision.Orders.Application.Features;
using FoodVision.Shared.Core.Abstractions;
using FoodVision.Tables.Application.Features;
using FoodVision.Tables.Contracts;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Presentation;

[ApiController]
[Route("api/platform")]
public sealed partial class PlatformController(
    IDispatcher dispatcher,
    AnalyticsClient analyticsClient,
    PlatformStateStore stateStore,
    StaticDemoRepository staticDemoRepo,
    AssistantService assistantService,
    NotificationService notificationService) : ControllerBase
{
    private static readonly VenueDefinition[] DefaultVenues =
    [
        new("pat", "На Патриарших", "Москва · Малая Бронная, 18", "sample_video_1", "hall-01", "CAM 01", "Основной зал"),
        new("pok", "На Покровке", "Москва · Покровка, 16", "cctv_restaurant_demo", "hall-01", "CAM 01", "Основной зал"),
    ];

    private static readonly string[] RuDayNames = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
    private static readonly CultureInfo RuCulture = CultureInfo.GetCultureInfo("ru-RU");

    [GeneratedRegex(@"(\d+(?:[.,]\d+)?)")]
    private static partial Regex NumberRegex();

    [HttpGet("overview")]
    public async Task<IActionResult> GetOverview(
        [FromQuery] string? period = null,
        [FromQuery] string? from = null,
        [FromQuery] string? to = null,
        [FromQuery] int? tzOffsetMinutes = null,
        CancellationToken cancellationToken = default)
    {
        var offset = tzOffsetMinutes.HasValue
            ? TimeSpan.FromMinutes(Math.Clamp(tzOffsetMinutes.Value, -720, 840))
            : TimeSpan.Zero;
        var localNow = DateTimeOffset.UtcNow.ToOffset(offset);
        var today = DateOnly.FromDateTime(localNow.Date);
        var (fromDate, toDate) = ResolveDateRange(period, from, to, today);
        var heatmapEndDate = toDate;
        var heatmapStartDate = fromDate < toDate.AddDays(-6) ? fromDate : toDate.AddDays(-6);
        var rangeStartUtc = new DateTimeOffset(fromDate.ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var rangeEndUtc = new DateTimeOffset(toDate.ToDateTime(TimeOnly.MaxValue), offset).ToUniversalTime();
        var heatmapStartUtc = new DateTimeOffset(heatmapStartDate.ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var heatmapEndUtc = new DateTimeOffset(heatmapEndDate.ToDateTime(TimeOnly.MaxValue), offset).ToUniversalTime();

        var analyticsNode = await analyticsClient.GetCamerasAsync(cancellationToken);
        var analyticsCameras = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        if (analyticsNode?["cameras"] is JsonArray camArr)
        {
            foreach (var item in camArr)
            {
                if (item is null) continue;
                var venueId = item["venueId"]?.GetValue<string>();
                var camId = item["cameraId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(venueId) && !string.IsNullOrWhiteSpace(camId))
                {
                    analyticsCameras[$"{venueId}:{camId}"] = item;
                }
            }
        }

        var configuredCameras = await stateStore.GetCamerasAsync(null, cancellationToken);
        var camerasByVenue = configuredCameras
            .GroupBy(c => c.VenueId, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);

        var venueSnapshots = new List<object>(DefaultVenues.Length);
        foreach (var v in DefaultVenues)
        {
            var venueCams = camerasByVenue.TryGetValue(v.Id, out var camList) && camList.Count > 0
                ? camList
                : [new CameraConfigDto($"{v.Id}:{v.CameraId}", v.Id, v.CameraId, v.CameraCode, v.CameraName, v.Name, "mp4", "", "", true)];
            var primaryCam = venueCams[0];
            var sessionId = $"{v.Id}-{primaryCam.CameraId}";

            var zonesRes = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(
                new(v.Id),
                cancellationToken);

            var allTablesStates = new List<TableSessionStateDto>();
            var allEvents = new List<TableEventDto>();
            var allOccSessions = new List<OccupancySessionDto>();
            var allOrders = new List<OrderDetailsDto>();

            foreach (var cam in venueCams)
            {
                var camSessionId = $"{v.Id}-{cam.CameraId}";
                var tRes = await dispatcher.Send<IReadOnlyList<TableSessionStateDto>, GetSessionTablesQuery>(
                    new(camSessionId),
                    cancellationToken);
                allTablesStates.AddRange(tRes.Value);

                var eRes = await dispatcher.Send<IReadOnlyList<TableEventDto>, GetSessionEventsQuery>(
                    new(camSessionId),
                    cancellationToken);
                allEvents.AddRange(eRes.Value);

                var sRes = await stateStore.GetOccupancySessionsAsync(camSessionId, cancellationToken);
                allOccSessions.AddRange(sRes);

                var oRes = await dispatcher.Send<IReadOnlyList<OrderDetailsDto>, GetOrdersBySessionQuery>(
                    new(camSessionId),
                    cancellationToken);
                if (oRes.IsSuccess) allOrders.AddRange(oRes.Value);
            }

            // Deduplicate table states across multiple cameras of the same venue without double-counting
            var dedupTables = allTablesStates
                .GroupBy(t => t.TableId, StringComparer.OrdinalIgnoreCase)
                .Select(g => g
                    .OrderByDescending(t => string.Equals(t.VideoFreshness, "Fresh", StringComparison.OrdinalIgnoreCase))
                    .ThenByDescending(t => t.UpdatedAt)
                    .First())
                .ToList();

            var orderedEvents = allEvents
                .Where(e => !(string.Equals(e.EventType, "StaffApproached", StringComparison.Ordinal)
                              && (e.Description?.Contains('#') == true)))
                .OrderByDescending(e => e.Timestamp)
                .Take(200)
                .ToList();
            var orderedSessions = allOccSessions
                .OrderByDescending(s => s.Id)
                .Take(100)
                .ToList();

            var rawPeriodSnapshots = await stateStore.GetOccupancySnapshotsAsync(
                v.Id, rangeStartUtc, rangeEndUtc, cancellationToken);
            var rawHeatmapSnapshots = await stateStore.GetOccupancySnapshotsAsync(
                v.Id, heatmapStartUtc, heatmapEndUtc, cancellationToken);

            var tableZonesOnly = zonesRes.Value
                .Where(z => string.Equals(z.ZoneType, "table", StringComparison.OrdinalIgnoreCase))
                .ToList();
            var totalCapacity = Math.Max(0, tableZonesOnly.Sum(z => z.Capacity));

            var projectedPeriod = staticDemoRepo.ProjectLoopedSnapshotsForWindow(
                v.Id, fromDate, toDate, offset, totalCapacity, tableZonesOnly.Count, rawPeriodSnapshots);
            var projectedHeatmap = staticDemoRepo.ProjectLoopedSnapshotsForWindow(
                v.Id, heatmapStartDate, heatmapEndDate, offset, totalCapacity, tableZonesOnly.Count, rawHeatmapSnapshots);

            var periodSnapshots = AggregateVenueSnapshotsByBucket(projectedPeriod, totalCapacity);
            var heatmapSnapshots = AggregateVenueSnapshotsByBucket(projectedHeatmap, totalCapacity);

            var hourlyOccupancy = BuildHourlyOccupancy(periodSnapshots, totalCapacity, offset);
            var dailyHourlyHeatmap = BuildDailyHourlyHeatmap(heatmapSnapshots, totalCapacity, offset);
            var metricsSummary = BuildMetricsSummary(
                orderedSessions,
                periodSnapshots,
                allOrders);

            var enrichedEvents = orderedEvents.Select(e =>
            {
                var (actualValue, unit) = ExtractEventMetric(e);
                return new
                {
                    e.Id,
                    e.SessionId,
                    e.TableId,
                    e.EventType,
                    e.Source,
                    e.VideoPositionSeconds,
                    e.Timestamp,
                    e.Description,
                    e.ActionId,
                    e.Version,
                    e.CreatedAt,
                    e.ClipUrl,
                    actualValue,
                    unit,
                };
            }).ToList();

            analyticsCameras.TryGetValue($"{v.Id}:{primaryCam.CameraId}", out var runtimeCam);

            var venueCameraDtos = venueCams.Select(cam =>
            {
                analyticsCameras.TryGetValue($"{v.Id}:{cam.CameraId}", out var rt);
                return new
                {
                    id = cam.CameraId,
                    venueId = v.Id,
                    name = cam.Name,
                    code = cam.Code,
                    sourceType = cam.SourceType,
                    streamUrl = cam.StreamUrl,
                    videoFilename = rt?["videoFilename"]?.GetValue<string>() ?? cam.VideoFilename,
                    sessionId = $"{v.Id}-{cam.CameraId}",
                    status = rt?["status"]?.GetValue<string>() ?? "idle",
                    error = rt?["error"]?.GetValue<string>(),
                    videoTime = rt?["videoTime"]?.GetValue<double>() ?? 0.0,
                    durationSeconds = rt?["durationSeconds"]?.GetValue<double>() ?? 0.0,
                    frameWidth = rt?["frameWidth"]?.GetValue<int>() ?? 1280,
                    frameHeight = rt?["frameHeight"]?.GetValue<int>() ?? 720,
                    dataFreshness = rt?["dataFreshness"]?.GetValue<string>() ?? "NoData",
                    qualityStatus = rt?["qualityStatus"]?.GetValue<string>() ?? "unknown",
                    qualityIssues = rt?["qualityIssues"],
                    latestStatus = rt?["latestStatus"],
                };
            }).ToList();

            venueSnapshots.Add(new
            {
                id = v.Id,
                name = v.Name,
                address = v.Address,
                scenarioId = v.ScenarioId,
                camera = new
                {
                    id = primaryCam.CameraId,
                    venueId = v.Id,
                    name = primaryCam.Name,
                    code = primaryCam.Code,
                    sourceType = primaryCam.SourceType,
                    streamUrl = primaryCam.StreamUrl,
                    sessionId,
                    status = runtimeCam?["status"]?.GetValue<string>() ?? "idle",
                    error = runtimeCam?["error"]?.GetValue<string>(),
                    videoFilename = runtimeCam?["videoFilename"]?.GetValue<string>() ?? primaryCam.VideoFilename,
                    videoTime = runtimeCam?["videoTime"]?.GetValue<double>() ?? 0.0,
                    durationSeconds = runtimeCam?["durationSeconds"]?.GetValue<double>() ?? 0.0,
                    frameWidth = runtimeCam?["frameWidth"]?.GetValue<int>() ?? 1280,
                    frameHeight = runtimeCam?["frameHeight"]?.GetValue<int>() ?? 720,
                    dataFreshness = runtimeCam?["dataFreshness"]?.GetValue<string>() ?? "NoData",
                    qualityStatus = runtimeCam?["qualityStatus"]?.GetValue<string>() ?? "unknown",
                    qualityIssues = runtimeCam?["qualityIssues"],
                    latestStatus = runtimeCam?["latestStatus"],
                },
                cameras = venueCameraDtos,
                zones = zonesRes.Value,
                tableStates = dedupTables,
                staffPosts = await stateStore.GetStaffPostStatsAsync(v.Id, cancellationToken),
                events = enrichedEvents,
                occupancySessions = orderedSessions,
                hourlyOccupancy,
                dailyHourlyHeatmap,
                metricsSummary,
            });
        }

        var rules = await stateStore.GetRulesAsync(cancellationToken);
        var reviews = await stateStore.GetReviewsAsync(cancellationToken);
        var plans = await stateStore.GetPlansAsync(cancellationToken);

        return Ok(new
        {
            venues = venueSnapshots,
            rules,
            reviews,
            plans,
            periodRange = new
            {
                from = fromDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                to = toDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                today = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            },
        });
    }

    private static List<OccupancySnapshotRecord> AggregateVenueSnapshotsByBucket(
        IReadOnlyList<OccupancySnapshotRecord> snapshots,
        int venueCapacity)
    {
        if (snapshots.Count == 0)
            return [];

        // Bucket by 10-second intervals and aggregate distinct camera sessions without double-counting.
        var buckets = snapshots
            .GroupBy(s => s.RecordedAt.ToUnixTimeSeconds() / 10)
            .OrderBy(g => g.Key);

        var result = new List<OccupancySnapshotRecord>();
        foreach (var bucket in buckets)
        {
            var perSession = bucket
                .GroupBy(s => s.SessionId, StringComparer.OrdinalIgnoreCase)
                .Select(g => g.OrderByDescending(x => x.RecordedAt).First())
                .ToList();

            var rawSeated = perSession.Sum(x => x.SeatedGuests);
            var seated = venueCapacity > 0 ? Math.Min(venueCapacity, rawSeated) : rawSeated;
            var standing = perSession.Sum(x => x.StandingGuests);
            var totalGuests = seated + standing;
            var occupiedTables = perSession.Sum(x => x.OccupiedTables);
            var totalTables = perSession.Max(x => x.TotalTables);
            var cap = venueCapacity > 0 ? venueCapacity : perSession.Max(x => x.TotalCapacity);
            var latest = perSession.MaxBy(x => x.RecordedAt)!;

            result.Add(new OccupancySnapshotRecord(
                latest.RecordedAt,
                latest.VideoPositionSeconds,
                totalGuests,
                occupiedTables,
                totalTables,
                cap,
                standing,
                totalGuests,
                "venue-agg"));
        }
        return result;
    }

    private static (DateOnly From, DateOnly To) ResolveDateRange(
        string? period,
        string? fromRaw,
        string? toRaw,
        DateOnly today)
    {
        return period switch
        {
            "tomorrow" => (today.AddDays(-5), today.AddDays(1)),
            "yesterday" => (today.AddDays(-7), today.AddDays(-1)),
            "week" => (today.AddDays(-6), today),
            "custom" when DateOnly.TryParse(fromRaw, CultureInfo.InvariantCulture, out var f)
                     && DateOnly.TryParse(toRaw, CultureInfo.InvariantCulture, out var t) =>
                f <= t ? (f, t) : (t, f),
            "custom" when DateOnly.TryParse(toRaw, CultureInfo.InvariantCulture, out var anchor) =>
                (anchor.AddDays(-6), anchor),
            _ => (today.AddDays(-6), today),
        };
    }

    private static List<HourlyOccupancyPointDto> BuildHourlyOccupancy(
        IReadOnlyList<OccupancySnapshotRecord> snapshots,
        int defaultCapacity,
        TimeSpan offset)
    {
        var byHour = snapshots
            .GroupBy(s => s.RecordedAt.ToOffset(offset).Hour)
            .ToDictionary(g => g.Key, g => g.ToList());

        var minHour = byHour.Count > 0 ? Math.Min(10, byHour.Keys.Min()) : 10;
        var maxHour = byHour.Count > 0 ? Math.Max(22, byHour.Keys.Max()) : 22;

        var result = new List<HourlyOccupancyPointDto>();
        for (var hour = minHour; hour <= maxHour; hour++)
        {
            if (byHour.TryGetValue(hour, out var list) && list.Count > 0)
            {
                var avgGuests = Math.Round(list.Average(x => x.SeatedGuests), 1);
                var maxGuests = list.Max(x => x.SeatedGuests);
                var cap = Math.Max(1, list.Max(x => x.TotalCapacity) > 0 ? list.Max(x => x.TotalCapacity) : defaultCapacity);
                var pct = (int)Math.Clamp(Math.Round((avgGuests / cap) * 100.0), 0, 100);
                result.Add(new HourlyOccupancyPointDto(
                    hour,
                    $"{hour:00}:00",
                    avgGuests,
                    maxGuests,
                    pct,
                    list.Count,
                    true));
            }
            else
            {
                result.Add(new HourlyOccupancyPointDto(
                    hour,
                    $"{hour:00}:00",
                    0.0,
                    0,
                    0,
                    0,
                    false));
            }
        }
        return result;
    }

    private static List<DailyHourlyRowDto> BuildDailyHourlyHeatmap(
        IReadOnlyList<OccupancySnapshotRecord> snapshots,
        int defaultCapacity,
        TimeSpan offset)
    {
        if (snapshots.Count == 0)
            return [];

        var byDay = snapshots
            .GroupBy(s => DateOnly.FromDateTime(s.RecordedAt.ToOffset(offset).Date))
            .OrderByDescending(g => g.Key)
            .ToList();

        var allHours = snapshots.Select(s => s.RecordedAt.ToOffset(offset).Hour).ToList();
        var minHour = Math.Min(10, allHours.Min());
        var maxHour = Math.Max(22, allHours.Max());

        var rows = new List<DailyHourlyRowDto>(byDay.Count);
        foreach (var dayGroup in byDay)
        {
            var date = dayGroup.Key;
            var dayOfWeek = RuDayNames[(int)date.DayOfWeek];
            var dayLabel = $"{dayOfWeek} · {date.ToString("dd.MM", RuCulture)}";
            var cap = Math.Max(1, dayGroup.Max(x => x.TotalCapacity) > 0 ? dayGroup.Max(x => x.TotalCapacity) : defaultCapacity);

            var byHour = dayGroup
                .GroupBy(s => s.RecordedAt.ToOffset(offset).Hour)
                .ToDictionary(g => g.Key, g => g.ToList());

            var hours = new List<HourlyOccupancyPointDto>();
            for (var hour = minHour; hour <= maxHour; hour++)
            {
                if (byHour.TryGetValue(hour, out var list) && list.Count > 0)
                {
                    var avgGuests = Math.Round(list.Average(x => x.SeatedGuests), 1);
                    var maxGuests = list.Max(x => x.SeatedGuests);
                    var pct = (int)Math.Clamp(Math.Round((maxGuests / (double)cap) * 100.0), 0, 100);
                    hours.Add(new HourlyOccupancyPointDto(
                        hour,
                        $"{hour:00}:00",
                        avgGuests,
                        maxGuests,
                        pct,
                        list.Count,
                        true));
                }
                else
                {
                    hours.Add(new HourlyOccupancyPointDto(
                        hour,
                        $"{hour:00}:00",
                        0.0,
                        0,
                        0,
                        0,
                        false));
                }
            }

            rows.Add(new DailyHourlyRowDto(
                date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                dayLabel,
                cap,
                hours));
        }

        return rows;
    }

    private static VenueMetricsSummaryDto BuildMetricsSummary(
        IReadOnlyList<OccupancySessionDto> sessions,
        IReadOnlyList<OccupancySnapshotRecord> snapshots,
        IReadOnlyList<OrderDetailsDto> orders)
    {
        var snapPeak = snapshots.Count > 0 ? snapshots.Max(s => s.SeatedGuests) : 0;
        var sessPeak = sessions.Count > 0 ? sessions.Max(s => s.MaxPeople) : 0;
        var peakGuests = Math.Max(snapPeak, sessPeak);

        var completedDurations = sessions
            .Where(s => s.EndedAt.HasValue && s.EndedAt.Value >= s.StartedAt)
            .Select(s => s.EndedAt!.Value - s.StartedAt)
            .ToList();
        double? avgVisitSeconds = completedDurations.Count > 0
            ? Math.Round(completedDurations.Average(), 1)
            : null;

        var firstContacts = sessions
            .Where(s => s.FirstContactAt.HasValue)
            .Select(s => s.FirstContactAt!.Value)
            .ToList();
        double? avgFirstContactSeconds = firstContacts.Count > 0
            ? Math.Round(firstContacts.Average(), 1)
            : null;

        var cleanDurations = sessions
            .Where(s => s.CleaningDurationSeconds.HasValue)
            .Select(s => s.CleaningDurationSeconds!.Value)
            .ToList();
        double? avgCleaningSeconds = cleanDurations.Count > 0
            ? Math.Round(cleanDurations.Average(), 1)
            : null;

        var totalApproaches = sessions.Sum(s => s.StaffVisitsCount);
        var slaViolationsCount = sessions.Count(s => s.SlaViolated);

        var hasPosData = orders.Count > 0;
        var foodDurations = orders
            .Where(o => o.FirstDishServedAt.HasValue)
            .Select(o => Math.Max(0.0, (o.FirstDishServedAt!.Value - o.OpenedAt).TotalSeconds))
            .ToList();
        double? avgOrderToFoodSeconds = foodDurations.Count > 0
            ? Math.Round(foodDurations.Average(), 1)
            : null;

        var billDurations = orders
            .Where(o => o.PaidAt.HasValue && o.ClosedAt.HasValue)
            .Select(o => Math.Max(0.0, (o.ClosedAt!.Value - o.PaidAt!.Value).TotalSeconds))
            .ToList();
        double? avgBillToCloseSeconds = billDurations.Count > 0
            ? Math.Round(billDurations.Average(), 1)
            : null;

        return new VenueMetricsSummaryDto(
            peakGuests,
            sessions.Count,
            completedDurations.Count,
            avgVisitSeconds,
            avgFirstContactSeconds,
            avgCleaningSeconds,
            totalApproaches,
            slaViolationsCount,
            hasPosData,
            avgOrderToFoodSeconds,
            avgBillToCloseSeconds);
    }

    private static (double ActualValue, string Unit) ExtractEventMetric(TableEventDto evt)
    {
        var match = NumberRegex().Match(evt.Description ?? "");
        double? parsed = null;
        if (match.Success && double.TryParse(
                match.Groups[1].Value.Replace(',', '.'),
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out var num))
        {
            parsed = num;
        }

        return evt.EventType switch
        {
            "StaffApproached" => (Math.Round(parsed ?? evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "SlaOverdue" => (Math.Round(parsed ?? evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "ServiceStarted" => (Math.Round(evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "CleaningCompleted" => (Math.Round(parsed ?? 0, 1), "сек"),
            "CleaningRequired" or "CleaningStarted" => (Math.Round(evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "PeopleArrived" => (parsed ?? 1, "гостей"),
            "PeopleLeft" => (0, "гостей"),
            "PostUnattended" => (Math.Round(parsed ?? 0, 1), "сек"),
            "BreakExceeded" => (Math.Round(parsed ?? 0, 1), "сек"),
            "PhoneUsageDetected" => (Math.Round(parsed ?? 0, 1), "сек"),
            "CameraQualityAlert" => (Math.Round(parsed ?? evt.VideoPositionSeconds ?? 0, 1), "сек"),
            _ => (Math.Round(parsed ?? evt.VideoPositionSeconds ?? 0, 1), "сек"),
        };
    }

    [HttpGet("rules")]
    public async Task<IActionResult> GetRules(CancellationToken cancellationToken)
        => Ok(await stateStore.GetRulesAsync(cancellationToken));

    [HttpPut("rules")]
    public async Task<IActionResult> SaveRules([FromBody] RulesConfigDto rules, CancellationToken cancellationToken)
        => Ok(await stateStore.SaveRulesAsync(rules, cancellationToken));

    [HttpPost("rules/reset")]
    public async Task<IActionResult> ResetRules(CancellationToken cancellationToken)
        => Ok(await stateStore.SaveRulesAsync(PlatformStateStore.DefaultRules, cancellationToken));

    [HttpGet("notifications")]
    public async Task<IActionResult> GetNotifications(CancellationToken cancellationToken)
        => Ok(await stateStore.GetNotificationSettingsAsync(cancellationToken));

    [HttpPut("notifications")]
    public async Task<IActionResult> SaveNotifications(
        [FromBody] NotificationSettingsDto settings,
        CancellationToken cancellationToken)
        => Ok(await stateStore.SaveNotificationSettingsAsync(settings, cancellationToken));

    [HttpPost("notifications/test")]
    public async Task<IActionResult> TestNotifications(
        [FromBody] NotificationSettingsDto? settings,
        CancellationToken cancellationToken)
    {
        var effective = settings ?? await stateStore.GetNotificationSettingsAsync(cancellationToken);
        var (ok, message) = await notificationService.SendTestAsync(effective, cancellationToken);
        if (!ok) return BadRequest(new { error = message });
        return Ok(new { ok = true, message });
    }

    [HttpGet("reviews")]
    public async Task<IActionResult> GetReviews(CancellationToken cancellationToken)
        => Ok(await stateStore.GetReviewsAsync(cancellationToken));

    [HttpPut("reviews/{eventId}")]
    public async Task<IActionResult> SaveReview(
        string eventId,
        [FromBody] EventReviewDto review,
        CancellationToken cancellationToken)
        => Ok(await stateStore.SaveReviewAsync(eventId, review, cancellationToken));

    [HttpGet("plans")]
    public async Task<IActionResult> GetPlans(CancellationToken cancellationToken)
        => Ok(await stateStore.GetPlansAsync(cancellationToken));

    [HttpPost("plans")]
    public async Task<IActionResult> SavePlan([FromBody] SavedPlanDto plan, CancellationToken cancellationToken)
        => Ok(await stateStore.SavePlanAsync(plan, cancellationToken));

    [HttpGet("forecast")]
    public async Task<IActionResult> GetShiftForecast(
        [FromQuery] string? date = null,
        [FromQuery] string restaurant = "pat",
        [FromQuery] int? norm = null,
        [FromQuery] int? min = null,
        [FromQuery] int? tzOffsetMinutes = null,
        CancellationToken cancellationToken = default)
    {
        var offset = tzOffsetMinutes.HasValue
            ? TimeSpan.FromMinutes(Math.Clamp(tzOffsetMinutes.Value, -720, 840))
            : TimeSpan.Zero;
        var localNow = DateTimeOffset.UtcNow.ToOffset(offset);
        var defaultTarget = DateOnly.FromDateTime(localNow.Date.AddDays(1));
        var targetDate = DateOnly.TryParse(date, CultureInfo.InvariantCulture, out var parsedDate)
            ? parsedDate
            : defaultTarget;

        var rules = await stateStore.GetRulesAsync(cancellationToken);
        var effectiveNorm = Math.Max(1, norm ?? rules.Guests);
        var effectiveMin = Math.Max(1, min ?? rules.Min);

        var historyStartUtc = new DateTimeOffset(targetDate.AddDays(-56).ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var historyEndUtc = localNow.ToUniversalTime();

        var scopeVenues = string.Equals(restaurant, "all", StringComparison.OrdinalIgnoreCase)
            ? DefaultVenues.Select(v => v.Id).ToArray()
            : [restaurant];

        var allAggregated = new List<OccupancySnapshotRecord>();
        var totalCapacity = 0;
        foreach (var vid in scopeVenues)
        {
            var zones = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(new(vid), cancellationToken);
            var tableZonesOnly = zones.Value
                .Where(z => string.Equals(z.ZoneType, "table", StringComparison.OrdinalIgnoreCase))
                .ToList();
            var cap = Math.Max(0, tableZonesOnly.Sum(z => z.Capacity));
            totalCapacity += cap;
            var raw = await stateStore.GetOccupancySnapshotsAsync(vid, historyStartUtc, historyEndUtc, cancellationToken);
            var rawHistoryDays = raw
                .Select(s => DateOnly.FromDateTime(s.RecordedAt.ToOffset(offset).Date))
                .Distinct()
                .Count();
            var forecastHistory = rawHistoryDays < 2
                ? Array.Empty<OccupancySnapshotRecord>()
                : raw.ToArray();
            var projected = staticDemoRepo.ProjectLoopedSnapshotsForWindow(
                vid,
                targetDate.AddDays(-7),
                targetDate.AddDays(-1),
                offset,
                cap,
                tableZonesOnly.Count,
                forecastHistory);
            allAggregated.AddRange(AggregateVenueSnapshotsByBucket(projected, cap));
        }
        if (totalCapacity <= 0) totalCapacity = 24;

        // Combine multi-venue timestamps into hourly averages if restaurant == "all"
        var sameWeekdaySnapshots = allAggregated
            .Where(s => s.RecordedAt.ToOffset(offset).DayOfWeek == targetDate.DayOfWeek)
            .ToList();
        var usedSameWeekdayOnly = sameWeekdaySnapshots.Count > 0;
        var sourceSnapshots = usedSameWeekdayOnly ? sameWeekdaySnapshots : allAggregated;

        var distinctDays = sourceSnapshots
            .Select(s => DateOnly.FromDateTime(s.RecordedAt.ToOffset(offset).Date))
            .Distinct()
            .Count();

        var byHour = sourceSnapshots
            .GroupBy(s => s.RecordedAt.ToOffset(offset).Hour)
            .ToDictionary(g => g.Key, g => g.ToList());

        var hoursList = new List<object>();
        var hourlyRecords = new List<(int Hour, string Label, double AvgGuests, int PeakGuests, int Pct, string LoadZone, int Waiters, int Hostess, int Bartenders, bool HasData)>();

        for (var hour = 10; hour <= 22; hour++)
        {
            if (byHour.TryGetValue(hour, out var list) && list.Count > 0)
            {
                var perDayStats = list
                    .GroupBy(x => DateOnly.FromDateTime(x.RecordedAt.ToOffset(offset).Date))
                    .Select(dg => (Avg: dg.Average(x => x.TotalGuests > 0 ? x.TotalGuests : x.SeatedGuests), Peak: dg.Max(x => x.TotalGuests > 0 ? x.TotalGuests : x.SeatedGuests)))
                    .ToList();
                var avgGuests = Math.Round(perDayStats.Average(x => x.Avg), 1);
                var peakGuests = (int)Math.Ceiling(perDayStats.Average(x => x.Peak));
                var pct = (int)Math.Clamp(Math.Round((peakGuests / (double)totalCapacity) * 100.0), 0, 100);
                var waiters = peakGuests > 0 ? Math.Max(effectiveMin, (int)Math.Ceiling(peakGuests / (double)effectiveNorm)) : effectiveMin;
                var hostess = peakGuests >= effectiveNorm ? 1 : 0;
                var bartenders = peakGuests >= effectiveNorm * 2 ? 2 : 1;
                hourlyRecords.Add((hour, $"{hour:00}:00", avgGuests, peakGuests, pct, "normal", waiters, hostess, bartenders, true));
            }
            else
            {
                hourlyRecords.Add((hour, $"{hour:00}:00", 0.0, 0, 0, "no_data", effectiveMin, 0, 1, false));
            }
        }

        var maxPeakAcrossHours = hourlyRecords.Where(h => h.HasData).Select(h => h.PeakGuests).DefaultIfEmpty(0).Max();
        var maxRecommendedWaiters = maxPeakAcrossHours > 0
            ? Math.Max(effectiveMin, (int)Math.Ceiling(maxPeakAcrossHours / (double)effectiveNorm))
            : effectiveMin;
        var classified = hourlyRecords.Select(h =>
        {
            var zone = "no_data";
            if (h.HasData)
            {
                if (h.Pct >= 70 || (maxPeakAcrossHours > 0 && h.PeakGuests >= Math.Ceiling(maxPeakAcrossHours * 0.80)))
                    zone = "peak";
                else if (h.Pct <= 25 || h.PeakGuests <= Math.Max(2, effectiveNorm / 2))
                    zone = "low";
                else
                    zone = "normal";
            }
            return (h.Hour, h.Label, h.AvgGuests, h.PeakGuests, h.Pct, zone, h.Waiters, h.Hostess, h.Bartenders, h.HasData);
        }).ToList();

        foreach (var h in classified)
        {
            hoursList.Add(new
            {
                hour = h.Hour,
                label = h.Label,
                expectedAvgGuests = h.AvgGuests,
                expectedPeakGuests = h.PeakGuests,
                expectedOccupancyPct = h.Pct,
                loadZone = h.zone,
                waiters = h.Waiters,
                hostess = h.Hostess,
                bartenders = h.Bartenders,
                totalStaff = h.Waiters + h.Hostess + h.Bartenders,
                hasData = h.HasData,
            });
        }

        var peakIntervals = classified
            .Where(h => h.zone == "peak")
            .Select(h => new { hour = h.Hour, label = h.Label, expectedPeakGuests = h.PeakGuests, occupancyPct = h.Pct, recommendedWaiters = h.Waiters })
            .ToList();
        var lowLoadIntervals = hourlyRecords
            .Where(h => h.HasData && (
                h.Pct <= 25 ||
                h.PeakGuests <= Math.Max(2, effectiveNorm / 2) ||
                (maxRecommendedWaiters > effectiveMin &&
                    (h.Waiters == effectiveMin || h.AvgGuests <= effectiveNorm * effectiveMin))))
            .Select(h => new
            {
                hour = h.Hour,
                label = h.Label,
                expectedPeakGuests = h.PeakGuests,
                occupancyPct = h.Pct,
                recommendedWaiters = Math.Max(effectiveMin, (int)Math.Ceiling(h.AvgGuests / effectiveNorm)),
            })
            .ToList();

        var dayHalf = classified.Where(h => h.Hour < 16).ToList();
        var eveningHalf = classified.Where(h => h.Hour >= 16).ToList();
        object BuildHalfShift(string title, string range, List<(int Hour, string Label, double AvgGuests, int PeakGuests, int Pct, string zone, int Waiters, int Hostess, int Bartenders, bool HasData)> slice)
        {
            var active = slice.Where(x => x.HasData).ToList();
            var peakG = active.Count > 0 ? active.Max(x => x.PeakGuests) : 0;
            var avgG = active.Count > 0 ? Math.Round(active.Average(x => x.AvgGuests), 1) : 0.0;
            var w = active.Count > 0 ? active.Max(x => x.Waiters) : effectiveMin;
            var ho = active.Count > 0 ? active.Max(x => x.Hostess) : 0;
            var ba = active.Count > 0 ? active.Max(x => x.Bartenders) : 1;
            return new
            {
                title,
                range,
                peakGuests = peakG,
                avgGuests = avgG,
                waiters = w,
                hostess = ho,
                bartenders = ba,
                totalStaff = w + ho + ba,
            };
        }

        var overallPeak = maxPeakAcrossHours;
        var overallWaiters = maxRecommendedWaiters;
        var overallHostess = overallPeak >= effectiveNorm ? 1 : 0;
        var overallBartenders = overallPeak >= effectiveNorm * 2 ? 2 : 1;

        return Ok(new
        {
            date = targetDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            dayOfWeek = RuDayNames[(int)targetDate.DayOfWeek],
            restaurant,
            norm = effectiveNorm,
            minWaiters = effectiveMin,
            totalCapacity,
            historyDaysCount = distinctDays,
            usedSameWeekdayOnly,
            peakGuests = overallPeak,
            recommendedRoles = new
            {
                waiters = overallWaiters,
                hostess = overallHostess,
                bartenders = overallBartenders,
                total = overallWaiters + overallHostess + overallBartenders,
            },
            halfShifts = new[]
            {
                BuildHalfShift("Дневная полусмена", "10:00–16:00", dayHalf),
                BuildHalfShift("Вечерняя полусмена", "16:00–23:00", eveningHalf),
            },
            peakIntervals,
            lowLoadIntervals,
            hours = hoursList,
        });
    }

    [HttpPost("reports/excel")]
    public async Task<IActionResult> ExportExcelReport(CancellationToken cancellationToken)
    {
        using var reader = new StreamReader(Request.Body, System.Text.Encoding.UTF8);
        var rawJson = await reader.ReadToEndAsync(cancellationToken);
        var (statusCode, bytes, contentType) = await analyticsClient.PostBinaryAsync(
            "/api/reports/excel",
            string.IsNullOrWhiteSpace(rawJson) ? "{}" : rawJson,
            cancellationToken);
        if (statusCode < 200 || statusCode >= 300)
        {
            return StatusCode(statusCode, new { error = "Не удалось сформировать Excel-отчёт" });
        }
        return File(bytes, contentType, "restovision-report.xlsx");
    }

    [HttpPost("assistant/chat")]
    public async Task<IActionResult> AssistantChat(
        [FromBody] AssistantChatRequest request,
        CancellationToken cancellationToken)
    {
        var response = await assistantService.ChatAsync(request, cancellationToken);
        return Ok(response);
    }

    private sealed record VenueDefinition(
        string Id,
        string Name,
        string Address,
        string ScenarioId,
        string CameraId,
        string CameraCode,
        string CameraName);
}
