using FoodVision.Api.Services;
using FoodVision.Shared.Core.Abstractions;
using FoodVision.Tables.Application.Features;
using FoodVision.Tables.Contracts;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Presentation;

[ApiController]
[Route("api/cameras")]
public sealed class CamerasController(
    AnalyticsClient analyticsClient,
    IDispatcher dispatcher) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> ListCameras(CancellationToken cancellationToken)
    {
        var analyticsData = await analyticsClient.GetCamerasAsync(cancellationToken);
        return Ok(analyticsData ?? new System.Text.Json.Nodes.JsonObject
        {
            ["cameras"] = new System.Text.Json.Nodes.JsonArray()
        });
    }

    [HttpPost("{venueId}/{cameraId}/start")]
    public async Task<IActionResult> StartCamera(
        string venueId,
        string cameraId,
        CancellationToken cancellationToken)
    {
        var zonesResult = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(
            new(venueId),
            cancellationToken);

        if (zonesResult.Value.Count == 0)
        {
            return BadRequest(new
            {
                error = $"Сначала разметьте и сохраните зоны столов для ресторана '{venueId}'."
            });
        }

        var (statusCode, body) = await analyticsClient.ForwardPostAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/start",
            cancellationToken);

        return new ContentResult
        {
            StatusCode = statusCode,
            Content = body,
            ContentType = "application/json"
        };
    }

    [HttpPost("{venueId}/{cameraId}/stop")]
    public async Task<IActionResult> StopCamera(
        string venueId,
        string cameraId,
        CancellationToken cancellationToken)
    {
        var (statusCode, body) = await analyticsClient.ForwardPostAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/stop",
            cancellationToken);

        return new ContentResult
        {
            StatusCode = statusCode,
            Content = body,
            ContentType = "application/json"
        };
    }

    [HttpPost("{venueId}/{cameraId}/autodetect")]
    public async Task<IActionResult> Autodetect(
        string venueId,
        string cameraId,
        [FromQuery] double? time,
        CancellationToken cancellationToken)
    {
        var query = time.HasValue ? $"?time={time.Value.ToString(System.Globalization.CultureInfo.InvariantCulture)}" : "";
        var (statusCode, body) = await analyticsClient.ForwardPostAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/autodetect{query}",
            cancellationToken);

        return new ContentResult
        {
            StatusCode = statusCode,
            Content = body,
            ContentType = "application/json"
        };
    }

    [HttpGet("{venueId}/{cameraId}/frame")]
    public async Task<IActionResult> GetFrame(
        string venueId,
        string cameraId,
        [FromQuery] double? time,
        CancellationToken cancellationToken)
    {
        var query = time.HasValue ? $"?time={time.Value.ToString(System.Globalization.CultureInfo.InvariantCulture)}" : "";
        using var upstream = await analyticsClient.GetRawAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/frame{query}",
            null,
            cancellationToken);

        if (!upstream.IsSuccessStatusCode)
        {
            return StatusCode((int)upstream.StatusCode, await upstream.Content.ReadAsStringAsync(cancellationToken));
        }

        foreach (var header in new[] { "X-Video-Time", "X-Frame-Width", "X-Frame-Height" })
        {
            if (upstream.Headers.TryGetValues(header, out var values))
            {
                Response.Headers[header] = values.ToArray();
            }
        }
        Response.Headers["Access-Control-Expose-Headers"] = "X-Video-Time, X-Frame-Width, X-Frame-Height";

        var bytes = await upstream.Content.ReadAsByteArrayAsync(cancellationToken);
        return File(bytes, upstream.Content.Headers.ContentType?.ToString() ?? "image/jpeg");
    }

    [HttpGet("{venueId}/{cameraId}/video")]
    public async Task GetVideo(
        string venueId,
        string cameraId,
        CancellationToken cancellationToken)
    {
        var rangeHeader = Request.Headers.Range.FirstOrDefault();
        using var upstream = await analyticsClient.GetRawAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/video",
            rangeHeader,
            cancellationToken);

        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString() ?? "video/mp4";
        if (upstream.Content.Headers.ContentLength.HasValue)
        {
            Response.ContentLength = upstream.Content.Headers.ContentLength.Value;
        }
        if (upstream.Content.Headers.ContentRange is not null)
        {
            Response.Headers.ContentRange = upstream.Content.Headers.ContentRange.ToString();
        }
        if (upstream.Headers.AcceptRanges.Count > 0)
        {
            Response.Headers.AcceptRanges = upstream.Headers.AcceptRanges.ToString();
        }

        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        await stream.CopyToAsync(Response.Body, cancellationToken);
    }

    [HttpGet("{venueId}/{cameraId}/stream")]
    public async Task Stream(
        string venueId,
        string cameraId,
        [FromQuery] string mode = "video",
        CancellationToken cancellationToken = default)
    {
        var bufferingFeature = HttpContext.Features.Get<IHttpResponseBodyFeature>();
        bufferingFeature?.DisableBuffering();

        using var upstream = await analyticsClient.GetRawAsync(
            $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/stream?mode={Uri.EscapeDataString(mode)}",
            null,
            cancellationToken);

        Response.StatusCode = (int)upstream.StatusCode;
        Response.ContentType = upstream.Content.Headers.ContentType?.ToString()
            ?? "multipart/x-mixed-replace; boundary=frame";
        Response.Headers.CacheControl = "no-store, no-cache";

        await using var stream = await upstream.Content.ReadAsStreamAsync(cancellationToken);
        var buffer = new byte[16 * 1024];
        while (!cancellationToken.IsCancellationRequested)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(0, buffer.Length), cancellationToken);
            if (read <= 0) break;
            await Response.Body.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
            await Response.Body.FlushAsync(cancellationToken);
        }
    }
}
