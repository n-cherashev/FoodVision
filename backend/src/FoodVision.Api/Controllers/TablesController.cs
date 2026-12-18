using FoodVision.Application.Features.Tables;
using FoodVision.Application.Features.Tables.Models;
using FoodVision.Domain.Tables;
using FoodVision.Shared.Core.Abstractions;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Controllers;

[ApiController]
[Route("api/tables")]
public sealed class TablesController(IDispatcher dispatcher) : ControllerBase
{
    [HttpGet("{sessionId}")]
    public async Task<IActionResult> GetSessionTables(string sessionId, CancellationToken cancellationToken) =>
        Ok((await dispatcher.Send<IReadOnlyList<TableSessionStateDto>, GetSessionTablesQuery>(new(sessionId), cancellationToken)).Value);

    [HttpGet("{sessionId}/{tableId}")]
    public async Task<IActionResult> GetTableState(string sessionId, string tableId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<TableSessionStateDto, GetTableSessionStateQuery>(new(sessionId, tableId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : NotFound(new { error = result.Error });
    }

    [HttpGet("{sessionId}/events")]
    public async Task<IActionResult> GetSessionEvents(string sessionId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<IReadOnlyList<TableEventDto>, GetSessionEventsQuery>(new(sessionId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpGet("{sessionId}/{tableId}/events")]
    public async Task<IActionResult> GetTableEvents(string sessionId, string tableId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<IReadOnlyList<TableEventDto>, GetTableEventsQuery>(new(sessionId, tableId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost("cleaning/confirm")]
    public async Task<IActionResult> ConfirmCleaning([FromBody] ConfirmCleaningRequest request, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<TableSessionStateDto, ConfirmTableCleaningCommand>(
            new(request.SessionId, request.TableId, request.VideoPositionSeconds, request.Timestamp ?? DateTimeOffset.UtcNow), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost("observation")]
    public async Task<IActionResult> ApplyObservation([FromBody] ApplyObservationRequest request, CancellationToken cancellationToken)
    {
        var events = request.ServiceEvents?.Select(item => new VideoObservationEvent(item.EventType, item.VideoPositionSeconds, item.Description, item.ClipUrl)).ToList();
        var result = await dispatcher.Send<TableSessionStateDto, ApplyVideoObservationCommand>(
            new(request.SessionId, request.TableId, request.HasPeople ?? request.OccupantsCount > 0, request.OccupantsCount,
                request.HasItemsOnTable, request.Freshness, request.VideoPositionSeconds, request.Timestamp ?? DateTimeOffset.UtcNow,
                request.ActionId, request.RestaurantId ?? "default", request.ServiceState, events), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpGet("zones")]
    public async Task<IActionResult> GetZones([FromQuery] string restaurantId = "default", CancellationToken cancellationToken = default) =>
        Ok((await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(new(restaurantId), cancellationToken)).Value);

    [HttpPut("zones")]
    public async Task<IActionResult> SaveZones([FromBody] IReadOnlyList<TableZoneDto> zones, [FromQuery] string restaurantId = "default", CancellationToken cancellationToken = default)
    {
        var result = await dispatcher.Send<IReadOnlyList<TableZoneDto>, SaveTableZonesCommand>(new(zones, restaurantId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }
}

public sealed record ConfirmCleaningRequest(string SessionId, string TableId, double VideoPositionSeconds = 0, DateTimeOffset? Timestamp = null);
public sealed record ObservationEventRequest(string EventType, double VideoPositionSeconds = 0, string Description = "", string? ClipUrl = null);
public sealed record ApplyObservationRequest(string SessionId, string TableId, int OccupantsCount = 0, bool HasItemsOnTable = false, DataFreshness Freshness = DataFreshness.Fresh, double VideoPositionSeconds = 0, DateTimeOffset? Timestamp = null, string? RestaurantId = null, bool? HasPeople = null, string? ActionId = null, string? ServiceState = null, IReadOnlyList<ObservationEventRequest>? ServiceEvents = null);
