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
    IDispatcher dispatcher,
    PlatformStateStore stateStore) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> ListCameras([FromQuery] string? venueId = null, CancellationToken cancellationToken = default)
    {
        var configured = await stateStore.GetCamerasAsync(venueId, cancellationToken);
        var analyticsData = await analyticsClient.GetCamerasAsync(cancellationToken);
        var runtimeMap = new Dictionary<string, System.Text.Json.Nodes.JsonNode>(StringComparer.Ordinal);
        if (analyticsData?["cameras"] is System.Text.Json.Nodes.JsonArray arr)
        {
            foreach (var item in arr)
            {
                if (item is null) continue;
                var v = item["venueId"]?.GetValue<string>();
                var c = item["cameraId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(v) && !string.IsNullOrWhiteSpace(c))
                    runtimeMap[$"{v}:{c}"] = item;
            }
        }

        if (configured.Count == 0 && analyticsData is not null)
            return Ok(analyticsData);

        var merged = configured.Select(cam =>
        {
            runtimeMap.TryGetValue(cam.Id, out var rt);
            return new
            {
                id = cam.Id,
                venueId = cam.VenueId,
                venueName = string.IsNullOrWhiteSpace(cam.VenueName)
                    ? rt?["venueName"]?.GetValue<string>() ?? cam.VenueId
                    : cam.VenueName,
                cameraId = cam.CameraId,
                code = cam.Code,
                name = cam.Name,
                sourceType = cam.SourceType,
                streamUrl = cam.StreamUrl,
                videoFilename = cam.VideoFilename,
                isActive = cam.IsActive,
                sessionId = $"{cam.VenueId}-{cam.CameraId}",
                status = rt?["status"]?.GetValue<string>() ?? "idle",
                error = rt?["error"]?.GetValue<string>(),
                videoTime = rt?["videoTime"]?.GetValue<double>() ?? 0.0,
                durationSeconds = rt?["durationSeconds"]?.GetValue<double>() ?? 0.0,
                fps = rt?["fps"]?.GetValue<double>() ?? 25.0,
                frameWidth = rt?["frameWidth"]?.GetValue<int>() ?? 1280,
                frameHeight = rt?["frameHeight"]?.GetValue<int>() ?? 720,
                zonesCount = rt?["zonesCount"]?.GetValue<int>() ?? 0,
                dataFreshness = rt?["dataFreshness"]?.GetValue<string>() ?? "NoData",
                qualityStatus = rt?["qualityStatus"]?.GetValue<string>() ?? "unknown",
                qualityIssues = rt?["qualityIssues"],
                latestStatus = rt?["latestStatus"],
            };
        }).ToList();

        return Ok(new { cameras = merged });
    }

    [HttpPost]
    public async Task<IActionResult> CreateCamera(
        [FromBody] UpsertCameraRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.VenueId) || string.IsNullOrWhiteSpace(request.CameraId))
            return BadRequest(new { error = "VenueId и CameraId обязательны." });

        var sourceType = (request.SourceType ?? "mp4").Trim().ToLowerInvariant();
        if (sourceType is not ("mp4" or "rtsp" or "http"))
            return BadRequest(new { error = "SourceType должен быть 'mp4', 'rtsp' или 'http'." });

        if (sourceType is "rtsp" or "http" && string.IsNullOrWhiteSpace(request.StreamUrl))
            return BadRequest(new { error = "Для RTSP/HTTP камеры необходимо указать StreamUrl." });

        var cam = new CameraConfigDto(
            $"{request.VenueId.Trim()}:{request.CameraId.Trim()}",
            request.VenueId.Trim(),
            request.CameraId.Trim(),
            string.IsNullOrWhiteSpace(request.Code) ? request.CameraId.Trim().ToUpperInvariant() : request.Code.Trim(),
            string.IsNullOrWhiteSpace(request.Name) ? request.CameraId.Trim() : request.Name.Trim(),
            request.VenueName?.Trim() ?? "",
            sourceType,
            request.StreamUrl?.Trim() ?? "",
            request.VideoFilename?.Trim() ?? "",
            request.IsActive);

        var saved = await stateStore.UpsertCameraAsync(cam, cancellationToken);
        await analyticsClient.ForwardJsonAsync(HttpMethod.Post, "/api/cameras", saved, cancellationToken);
        return Ok(saved);
    }

    [HttpPut("{venueId}/{cameraId}")]
    public async Task<IActionResult> UpdateCamera(
        string venueId,
        string cameraId,
        [FromBody] UpsertCameraRequest request,
        CancellationToken cancellationToken)
    {
        var sourceType = (request.SourceType ?? "mp4").Trim().ToLowerInvariant();
        if (sourceType is not ("mp4" or "rtsp" or "http"))
            return BadRequest(new { error = "SourceType должен быть 'mp4', 'rtsp' или 'http'." });

        var cam = new CameraConfigDto(
            $"{venueId.Trim()}:{cameraId.Trim()}",
            venueId.Trim(),
            cameraId.Trim(),
            string.IsNullOrWhiteSpace(request.Code) ? cameraId.Trim().ToUpperInvariant() : request.Code.Trim(),
            string.IsNullOrWhiteSpace(request.Name) ? cameraId.Trim() : request.Name.Trim(),
            request.VenueName?.Trim() ?? "",
            sourceType,
            request.StreamUrl?.Trim() ?? "",
            request.VideoFilename?.Trim() ?? "",
            request.IsActive);

        var saved = await stateStore.UpsertCameraAsync(cam, cancellationToken);
        await analyticsClient.ForwardJsonAsync(HttpMethod.Post, "/api/cameras", saved, cancellationToken);
        return Ok(saved);
    }

    [HttpDelete("{venueId}/{cameraId}")]
    public async Task<IActionResult> DeleteCamera(
        string venueId,
        string cameraId,
        CancellationToken cancellationToken)
    {
        try
        {
            await analyticsClient.ForwardPostAsync(
                $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/stop",
                cancellationToken);
            await analyticsClient.ForwardJsonAsync(
                HttpMethod.Delete,
                $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}",
                null,
                cancellationToken);
        }
        catch
        {
            // Continue deleting DB record even if analytics is offline
        }
        var removed = await stateStore.DeleteCameraAsync(venueId, cameraId, cancellationToken);
        if (!removed) return NotFound(new { error = $"Камера '{venueId}:{cameraId}' не найдена." });
        return Ok(new { deleted = true, venueId, cameraId });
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

    [HttpGet("/api/clips/{filename}")]
    public async Task GetClip(string filename, CancellationToken cancellationToken)
    {
        var rangeHeader = Request.Headers.Range.FirstOrDefault();
        using var upstream = await analyticsClient.GetRawAsync(
            $"/api/clips/{Uri.EscapeDataString(filename)}",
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

public sealed record UpsertCameraRequest(
    string VenueId,
    string CameraId,
    string? Code = null,
    string? Name = null,
    string? VenueName = null,
    string? SourceType = "mp4",
    string? StreamUrl = null,
    string? VideoFilename = null,
    bool IsActive = true);
