using FoodVision.Application.Abstractions.Analytics;
using FoodVision.Application.Features.Videos;
using FoodVision.Application.Features.Videos.Models;
using FoodVision.Shared.Core.Abstractions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Controllers;

[ApiController]
[Route("api/cameras")]
public sealed class CamerasController(IDispatcher dispatcher, IAnalyticsClient analytics) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List([FromQuery] string? venueId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<System.Text.Json.Nodes.JsonNode, ListCamerasQuery>(new(venueId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] UpsertCameraRequest request, CancellationToken cancellationToken) =>
        await Save(request.ToDto(), cancellationToken);

    [HttpPut("{venueId}/{cameraId}")]
    public async Task<IActionResult> Update(string venueId, string cameraId, [FromBody] UpsertCameraRequest request, CancellationToken cancellationToken) =>
        await Save(request.ToDto(venueId, cameraId), cancellationToken);

    [HttpDelete("{venueId}/{cameraId}")]
    public async Task<IActionResult> Delete(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<bool, DeleteCameraCommand>(new(venueId, cameraId), cancellationToken);
        if (result.IsFailure) return BadRequest(new { error = result.Error });
        return result.Value ? Ok(new { deleted = true, venueId, cameraId }) : NotFound(new { error = $"Camera '{venueId}:{cameraId}' was not found." });
    }

    [HttpPost("{venueId}/{cameraId}/start")]
    public Task<IActionResult> Start(string venueId, string cameraId, CancellationToken cancellationToken) => Forward(new StartCameraCommand(venueId, cameraId), cancellationToken);

    [HttpPost("{venueId}/{cameraId}/stop")]
    public Task<IActionResult> Stop(string venueId, string cameraId, CancellationToken cancellationToken) => Forward(new ForwardCameraCommand(venueId, cameraId, "stop"), cancellationToken);

    [HttpPost("{venueId}/{cameraId}/autodetect")]
    public Task<IActionResult> Autodetect(string venueId, string cameraId, [FromQuery] double? time, CancellationToken cancellationToken) => Forward(new ForwardCameraCommand(venueId, cameraId, "autodetect", time), cancellationToken);

    [HttpGet("{venueId}/{cameraId}/frame")]
    public async Task<IActionResult> Frame(string venueId, string cameraId, [FromQuery] double? time, CancellationToken cancellationToken)
    {
        var query = time.HasValue ? $"?time={time.Value.ToString(System.Globalization.CultureInfo.InvariantCulture)}" : "";
        using var upstream = await analytics.GetRawAsync($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/frame{query}", null, cancellationToken);
        if (!upstream.IsSuccessStatusCode) return StatusCode((int)upstream.StatusCode, await upstream.Content.ReadAsStringAsync(cancellationToken));
        foreach (var header in new[] { "X-Video-Time", "X-Frame-Width", "X-Frame-Height" }) if (upstream.Headers.TryGetValues(header, out var values)) Response.Headers[header] = values.ToArray();
        Response.Headers["Access-Control-Expose-Headers"] = "X-Video-Time, X-Frame-Width, X-Frame-Height";
        return File(await upstream.Content.ReadAsByteArrayAsync(cancellationToken), upstream.Content.Headers.ContentType?.ToString() ?? "image/jpeg");
    }

    [HttpGet("{venueId}/{cameraId}/video")]
    public Task Video(string venueId, string cameraId, CancellationToken cancellationToken) => CopyMedia($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/video", "video/mp4", cancellationToken);

    [HttpGet("/api/clips/{filename}")]
    public Task Clip(string filename, CancellationToken cancellationToken) => CopyMedia($"/api/clips/{Uri.EscapeDataString(filename)}", "video/mp4", cancellationToken);

    [HttpGet("{venueId}/{cameraId}/stream")]
    public async Task Stream(string venueId, string cameraId, [FromQuery] string mode = "video", CancellationToken cancellationToken = default)
    {
        HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
        using var upstream = await analytics.GetRawAsync($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/stream?mode={Uri.EscapeDataString(mode)}", null, cancellationToken);
        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString() ?? "multipart/x-mixed-replace; boundary=frame";
        Response.Headers.CacheControl = "no-store, no-cache";
        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        await stream.CopyToAsync(Response.Body, cancellationToken);
    }

    private async Task<IActionResult> Save(CameraDto camera, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraDto, SaveCameraCommand>(new(camera), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    private async Task<IActionResult> Forward(StartCameraCommand command, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraRuntimeResponse, StartCameraCommand>(command, cancellationToken);
        return result.IsSuccess ? JsonResponse(result.Value) : BadRequest(new { error = result.Error });
    }

    private async Task<IActionResult> Forward(ForwardCameraCommand command, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraRuntimeResponse, ForwardCameraCommand>(command, cancellationToken);
        return result.IsSuccess ? JsonResponse(result.Value) : BadRequest(new { error = result.Error });
    }

    private async Task CopyMedia(string path, string fallbackContentType, CancellationToken cancellationToken)
    {
        using var upstream = await analytics.GetRawAsync(path, Request.Headers.Range.FirstOrDefault(), cancellationToken);
        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString() ?? fallbackContentType;
        if (upstream.Content.Headers.ContentLength.HasValue) Response.ContentLength = upstream.Content.Headers.ContentLength.Value;
        if (upstream.Content.Headers.ContentRange is not null) Response.Headers.ContentRange = upstream.Content.Headers.ContentRange.ToString();
        if (upstream.Headers.AcceptRanges.Count > 0) Response.Headers.AcceptRanges = upstream.Headers.AcceptRanges.ToString();
        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        await stream.CopyToAsync(Response.Body, cancellationToken);
    }

    private static ContentResult JsonResponse(CameraRuntimeResponse response) => new()
    {
        StatusCode = response.StatusCode,
        Content = response.Body,
        ContentType = "application/json"
    };
}

public sealed record UpsertCameraRequest(string VenueId, string CameraId, string? Code = null, string? Name = null, string? VenueName = null, string? SourceType = "mp4", string? StreamUrl = null, string? VideoFilename = null, bool IsActive = true)
{
    public CameraDto ToDto(string? routeVenueId = null, string? routeCameraId = null)
    {
        var venueId = routeVenueId ?? VenueId;
        var cameraId = routeCameraId ?? CameraId;
        return new CameraDto($"{venueId}:{cameraId}", venueId, cameraId, Code ?? "", Name ?? "", VenueName ?? "", SourceType ?? "mp4", StreamUrl ?? "", VideoFilename ?? "", IsActive);
    }
}
