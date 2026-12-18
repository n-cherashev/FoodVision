using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodVision.Application.Abstractions.Analytics;
using Microsoft.Extensions.Logging;

namespace FoodVision.Infrastructure.Analytics;

public sealed class AnalyticsClient(HttpClient httpClient, ILogger<AnalyticsClient> logger) : IAnalyticsClient
{
    public async Task<JsonNode?> GetCamerasAsync(CancellationToken cancellationToken)
    {
        try
        {
            using var response = await httpClient.GetAsync("/api/cameras", cancellationToken);
            if (!response.IsSuccessStatusCode) return null;
            return JsonNode.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not fetch cameras from analytics service");
            return null;
        }
    }

    public async Task<(int StatusCode, string Body)> ForwardPostAsync(string path, CancellationToken cancellationToken)
    {
        using var response = await httpClient.PostAsync(path, null, cancellationToken);
        return ((int)response.StatusCode, await response.Content.ReadAsStringAsync(cancellationToken));
    }

    public async Task<(int StatusCode, string Body)> ForwardJsonAsync(HttpMethod method, string path, object? payload, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(method, path);
        if (payload is not null)
            request.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
        using var response = await httpClient.SendAsync(request, cancellationToken);
        return ((int)response.StatusCode, await response.Content.ReadAsStringAsync(cancellationToken));
    }

    public async Task ReloadCameraZonesAsync(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await httpClient.PostAsync($"/api/cameras/{Uri.EscapeDataString(venueId)}/{Uri.EscapeDataString(cameraId)}/reload-zones", null, cancellationToken);
            if (!response.IsSuccessStatusCode)
                logger.LogDebug("Analytics zone reload returned {Status}", response.StatusCode);
        }
        catch (Exception exception)
        {
            logger.LogDebug(exception, "Analytics zone reload skipped because the service is unreachable");
        }
    }

    public Task<HttpResponseMessage> GetRawAsync(string path, string? rangeHeader, CancellationToken cancellationToken)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (!string.IsNullOrWhiteSpace(rangeHeader) && RangeHeaderValue.TryParse(rangeHeader, out var range))
            request.Headers.Range = range;
        return httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
    }

    public async Task<(int StatusCode, byte[] Bytes, string ContentType)> PostBinaryAsync(string path, string rawJsonBody, CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = new StringContent(rawJsonBody, Encoding.UTF8, "application/json"),
        };
        using var response = await httpClient.SendAsync(request, cancellationToken);
        return ((int)response.StatusCode, await response.Content.ReadAsByteArrayAsync(cancellationToken),
            response.Content.Headers.ContentType?.ToString() ?? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    }
}
