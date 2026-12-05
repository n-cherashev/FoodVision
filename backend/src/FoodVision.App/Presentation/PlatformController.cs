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
    PlatformStateStore stateStore) : ControllerBase
{
    private static readonly VenueDefinition[] DefaultVenues =
    [
        new("pat", "На Патриарших", "Москва · Малая Бронная, 18", "waiter_lifecycle", "hall-01", "CAM 01", "Основной зал"),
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
        var rangeStartUtc = new DateTimeOffset(fromDate.ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var rangeEndUtc = new DateTimeOffset(toDate.ToDateTime(TimeOnly.MaxValue), offset).ToUniversalTime();
        var heatmapStartUtc = new DateTimeOffset(today.AddDays(-27).ToDateTime(TimeOnly.MinValue), offset).ToUniversalTime();
        var heatmapEndUtc = new DateTimeOffset(today.ToDateTime(TimeOnly.MaxValue), offset).ToUniversalTime();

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

        var venueSnapshots = new List<object>(DefaultVenues.Length);
        foreach (var v in DefaultVenues)
        {
            var sessionId = $"{v.Id}-{v.CameraId}";
            var zonesRes = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(
                new(v.Id),
                cancellationToken);
            var tablesRes = await dispatcher.Send<IReadOnlyList<TableSessionStateDto>, GetSessionTablesQuery>(
                new(sessionId),
                cancellationToken);
            var eventsRes = await dispatcher.Send<IReadOnlyList<TableEventDto>, GetSessionEventsQuery>(
                new(sessionId),
                cancellationToken);
            var ordersRes = await dispatcher.Send<IReadOnlyList<OrderDetailsDto>, GetOrdersBySessionQuery>(
                new(sessionId),
                cancellationToken);
            var occupancySessions = await stateStore.GetOccupancySessionsAsync(sessionId, cancellationToken);
            var periodSnapshots = await stateStore.GetOccupancySnapshotsAsync(
                v.Id, rangeStartUtc, rangeEndUtc, cancellationToken);
            var heatmapSnapshots = await stateStore.GetOccupancySnapshotsAsync(
                v.Id, heatmapStartUtc, heatmapEndUtc, cancellationToken);

            var totalCapacity = Math.Max(0, zonesRes.Value.Sum(z => z.Capacity));
            var hourlyOccupancy = BuildHourlyOccupancy(periodSnapshots, totalCapacity, offset);
            var dailyHourlyHeatmap = BuildDailyHourlyHeatmap(heatmapSnapshots, totalCapacity, offset);
            var metricsSummary = BuildMetricsSummary(
                occupancySessions,
                periodSnapshots,
                ordersRes.IsSuccess ? ordersRes.Value : Array.Empty<OrderDetailsDto>());

            var enrichedEvents = eventsRes.Value.Select(e =>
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
                    actualValue,
                    unit,
                };
            }).ToList();

            analyticsCameras.TryGetValue($"{v.Id}:{v.CameraId}", out var runtimeCam);

            venueSnapshots.Add(new
            {
                id = v.Id,
                name = v.Name,
                address = v.Address,
                scenarioId = v.ScenarioId,
                camera = new
                {
                    id = v.CameraId,
                    venueId = v.Id,
                    name = v.CameraName,
                    code = v.CameraCode,
                    sessionId,
                    status = runtimeCam?["status"]?.GetValue<string>() ?? "idle",
                    error = runtimeCam?["error"]?.GetValue<string>(),
                    videoFilename = runtimeCam?["videoFilename"]?.GetValue<string>() ?? "",
                    videoTime = runtimeCam?["videoTime"]?.GetValue<double>() ?? 0.0,
                    durationSeconds = runtimeCam?["durationSeconds"]?.GetValue<double>() ?? 0.0,
                    frameWidth = runtimeCam?["frameWidth"]?.GetValue<int>() ?? 1280,
                    frameHeight = runtimeCam?["frameHeight"]?.GetValue<int>() ?? 720,
                    latestStatus = runtimeCam?["latestStatus"],
                },
                zones = zonesRes.Value,
                tableStates = tablesRes.Value,
                events = enrichedEvents,
                occupancySessions,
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

    private static (DateOnly From, DateOnly To) ResolveDateRange(
        string? period,
        string? fromRaw,
        string? toRaw,
        DateOnly today)
    {
        return period switch
        {
            "yesterday" => (today.AddDays(-1), today.AddDays(-1)),
            "week" => (today.AddDays(-6), today),
            "custom" when DateOnly.TryParse(fromRaw, CultureInfo.InvariantCulture, out var f)
                     && DateOnly.TryParse(toRaw, CultureInfo.InvariantCulture, out var t) =>
                f <= t ? (f, t) : (t, f),
            _ => (today, today),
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
            "StaffApproached" => parsed.HasValue
                ? ((evt.Description?.Contains('#') == true ? (parsed.Value, "подход") : (Math.Round(parsed.Value, 1), "сек")))
                : (1, "подход"),
            "SlaOverdue" => (Math.Round(parsed ?? evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "ServiceStarted" => (Math.Round(evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "CleaningCompleted" => (Math.Round(parsed ?? 0, 1), "сек"),
            "CleaningRequired" or "CleaningStarted" => (Math.Round(evt.VideoPositionSeconds ?? 0, 1), "сек"),
            "PeopleArrived" => (parsed ?? 1, "гостей"),
            "PeopleLeft" => (0, "гостей"),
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

    private sealed record VenueDefinition(
        string Id,
        string Name,
        string Address,
        string ScenarioId,
        string CameraId,
        string CameraCode,
        string CameraName);
}
