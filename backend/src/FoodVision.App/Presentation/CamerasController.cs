using FoodVision.Api.Application.Cameras;
using FoodVision.Api.Services;
using FoodVision.Shared.Core.Abstractions;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Presentation;

[ApiController]
[Route("api/cameras")]
public sealed class CamerasController(AnalyticsClient analyticsClient, IDispatcher dispatcher) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> ListCameras([FromQuery] string? venueId = null, CancellationToken cancellationToken = default)
    {
        var result = await dispatcher.Send<System.Text.Json.Nodes.JsonNode, ListCamerasQuery>(new(venueId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost]
    public async Task<IActionResult> CreateCamera([FromBody] UpsertCameraRequest request, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraConfigDto, SaveCameraCommand>(new(request.ToCommand()), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPut("{venueId}/{cameraId}")]
    public async Task<IActionResult> UpdateCamera(string venueId, string cameraId, [FromBody] UpsertCameraRequest request, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraConfigDto, SaveCameraCommand>(new(request.ToCommand(), venueId, cameraId), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpDelete("{venueId}/{cameraId}")]
    public async Task<IActionResult> DeleteCamera(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<bool, DeleteCameraCommand>(new(venueId, cameraId), cancellationToken);
        if (result.IsFailure) return BadRequest(new { error = result.Error });
        return result.Value ? Ok(new { deleted = true, venueId, cameraId }) : NotFound(new { error = $"Camera '{venueId}:{cameraId}' was not found." });
    }

    [HttpPost("{venueId}/{cameraId}/start")]
    public async Task<IActionResult> StartCamera(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraProxyResponse, StartCameraCommand>(new(venueId, cameraId), cancellationToken);
        return result.IsSuccess ? JsonResponse(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost("{venueId}/{cameraId}/stop")]
    public async Task<IActionResult> StopCamera(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraProxyResponse, ForwardCameraCommand>(new(venueId, cameraId, "stop"), cancellationToken);
        return result.IsSuccess ? JsonResponse(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost("{venueId}/{cameraId}/autodetect")]
    public async Task<IActionResult> Autodetect(string venueId, string cameraId, [FromQuery] double? time, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<CameraProxyResponse, ForwardCameraCommand>(new(venueId, cameraId, "autodetect", time), cancellationToken);
        return result.IsSuccess ? JsonResponse(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpGet("{venueId}/{cameraId}/frame")]
    public async Task<IActionResult> GetFrame(string venueId, string cameraId, [FromQuery] double? time, CancellationToken cancellationToken)
    {
        var query = time.HasValue ? $"?time={time.Value.ToString(System.Globalization.CultureInfo.InvariantCulture)}" : "";
        using var upstream = await analyticsClient.GetRawAsync($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/frame{query}", null, cancellationToken);
        if (!upstream.IsSuccessStatusCode) return StatusCode((int)upstream.StatusCode, await upstream.Content.ReadAsStringAsync(cancellationToken));
        foreach (var header in new[] { "X-Video-Time", "X-Frame-Width", "X-Frame-Height" }) if (upstream.Headers.TryGetValues(header, out var values)) Response.Headers[header] = values.ToArray();
        Response.Headers["Access-Control-Expose-Headers"] = "X-Video-Time, X-Frame-Width, X-Frame-Height";
        return File(await upstream.Content.ReadAsByteArrayAsync(cancellationToken), upstream.Content.Headers.ContentType?.ToString() ?? "image/jpeg");
    }

    [HttpGet("{venueId}/{cameraId}/video")]
    public Task GetVideo(string venueId, string cameraId, CancellationToken cancellationToken) => CopyMedia($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/video", "video/mp4", cancellationToken);

    [HttpGet("/api/clips/{filename}")]
    public Task GetClip(string filename, CancellationToken cancellationToken) => CopyMedia($"/api/clips/{Uri.EscapeDataString(filename)}", "video/mp4", cancellationToken);

    [HttpGet("{venueId}/{cameraId}/stream")]
    public async Task Stream(string venueId, string cameraId, [FromQuery] string mode = "video", CancellationToken cancellationToken = default)
    {
        HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
        using var upstream = await analyticsClient.GetRawAsync($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/stream?mode={Uri.EscapeDataString(mode)}", null, cancellationToken);
        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString() ?? "multipart/x-mixed-replace; boundary=frame";
        Response.Headers.CacheControl = "no-store, no-cache";
        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        var buffer = new byte[16 * 1024];
        while (!cancellationToken.IsCancellationRequested)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(), cancellationToken);
            if (read <= 0) break;
            await Response.Body.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            await Response.Body.FlushAsync(cancellationToken);
        }
    }

    private ContentResult JsonResponse(CameraProxyResponse response) => new() { StatusCode = response.StatusCode, Content = response.Body, ContentType = "application/json" };

    private async Task CopyMedia(string path, string fallbackContentType, CancellationToken cancellationToken)
    {
        using var upstream = await analyticsClient.GetRawAsync(path, Request.Headers.Range.FirstOrDefault(), cancellationToken);
        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString() ?? fallbackContentType;
        if (upstream.Content.Headers.ContentLength.HasValue) Response.ContentLength = upstream.Content.Headers.ContentLength.Value;
        if (upstream.Content.Headers.ContentRange is not null) Response.Headers.ContentRange = upstream.Content.Headers.ContentRange.ToString();
        if (upstream.Headers.AcceptRanges.Count > 0) Response.Headers.AcceptRanges = upstream.Headers.AcceptRanges.ToString();
        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        await stream.CopyToAsync(Response.Body, cancellationToken);
    }
}

public sealed record UpsertCameraRequest(string VenueId, string CameraId, string? Code = null, string? Name = null, string? VenueName = null, string? SourceType = "mp4", string? StreamUrl = null, string? VideoFilename = null, bool IsActive = true)
{
    public CameraRequest ToCommand() => new(VenueId, CameraId, Code, Name, VenueName, SourceType, StreamUrl, VideoFilename, IsActive);
}
