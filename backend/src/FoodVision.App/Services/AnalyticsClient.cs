using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FoodVision.Api.Services;

public sealed class AnalyticsClient(HttpClient httpClient, ILogger<AnalyticsClient> logger)
{
    public async Task<JsonNode?> GetCamerasAsync(CancellationToken ct)
    {
        try
        {
            using var res = await httpClient.GetAsync("/api/cameras", ct);
            if (!res.IsSuccessStatusCode) return null;
            var json = await res.Content.ReadAsStringAsync(ct);
            return JsonNode.Parse(json);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not fetch cameras from analytics service");
            return null;
        }
    }

    public async Task<(int StatusCode, string Body)> ForwardPostAsync(string path, CancellationToken ct)
    {
        using var res = await httpClient.PostAsync(path, null, ct);
        var body = await res.Content.ReadAsStringAsync(ct);
        return ((int)res.StatusCode, body);
    }

    public async Task<(int StatusCode, string Body)> ForwardJsonAsync(
        HttpMethod method,
        string path,
        object? payload,
        CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, path);
        if (payload is not null)
        {
            req.Content = new StringContent(
                JsonSerializer.Serialize(payload),
                System.Text.Encoding.UTF8,
                "application/json");
        }
        using var res = await httpClient.SendAsync(req, ct);
        var body = await res.Content.ReadAsStringAsync(ct);
        return ((int)res.StatusCode, body);
    }

    public async Task ReloadCameraZonesAsync(string venueId, string cameraId, CancellationToken ct)
    {
        try
        {
            using var res = await httpClient.PostAsync(
                $"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/reload-zones",
                null,
                ct);
            if (!res.IsSuccessStatusCode)
            {
                logger.LogDebug("Analytics zone reload returned {Status}", res.StatusCode);
            }
        }
        catch (Exception ex)
        {
            logger.LogDebug(ex, "Analytics zone reload skipped (service unreachable)");
        }
    }

    public async Task<HttpResponseMessage> GetRawAsync(string path, string? rangeHeader, CancellationToken ct)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, path);
        if (!string.IsNullOrWhiteSpace(rangeHeader) && RangeHeaderValue.TryParse(rangeHeader, out var parsed))
        {
            req.Headers.Range = parsed;
        }
        return await httpClient.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
    }

    public async Task<(int StatusCode, byte[] Bytes, string ContentType)> PostBinaryAsync(
        string path,
        string rawJsonBody,
        CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = new StringContent(rawJsonBody, System.Text.Encoding.UTF8, "application/json"),
        };
        using var res = await httpClient.SendAsync(req, ct);
        var bytes = await res.Content.ReadAsByteArrayAsync(ct);
        var contentType = res.Content.Headers.ContentType?.ToString()
            ?? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        return ((int)res.StatusCode, bytes, contentType);
    }
}
