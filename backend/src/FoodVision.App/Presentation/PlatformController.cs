using System.Text.Json.Nodes;
using FoodVision.Api.Services;
using FoodVision.Shared.Core.Abstractions;
using FoodVision.Tables.Application.Features;
using FoodVision.Tables.Contracts;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Presentation;

[ApiController]
[Route("api/platform")]
public sealed class PlatformController(
    IDispatcher dispatcher,
    AnalyticsClient analyticsClient,
    PlatformStateStore stateStore) : ControllerBase
{
    private static readonly VenueDefinition[] DefaultVenues =
    [
        new("pat", "На Патриарших", "Москва · Малая Бронная, 18", "cctv_restaurant_demo", "hall-01", "CAM 01", "Основной зал"),
        new("pok", "На Покровке", "Москва · Покровка, 16", "waiter_lifecycle", "hall-01", "CAM 01", "Основной зал"),
    ];

    [HttpGet("overview")]
    public async Task<IActionResult> GetOverview(CancellationToken cancellationToken)
    {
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
            var occupancySessions = await stateStore.GetOccupancySessionsAsync(sessionId, cancellationToken);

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
                events = eventsRes.Value,
                occupancySessions,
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
        });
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
