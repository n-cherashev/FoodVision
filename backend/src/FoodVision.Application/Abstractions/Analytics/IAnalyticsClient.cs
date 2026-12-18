using System.Text.Json.Nodes;

namespace FoodVision.Application.Abstractions.Analytics;

public interface IAnalyticsClient
{
    Task<JsonNode?> GetCamerasAsync(CancellationToken cancellationToken);
    Task<(int StatusCode, string Body)> ForwardPostAsync(string path, CancellationToken cancellationToken);
    Task<(int StatusCode, string Body)> ForwardJsonAsync(HttpMethod method, string path, object? payload, CancellationToken cancellationToken);
    Task ReloadCameraZonesAsync(string venueId, string cameraId, CancellationToken cancellationToken);
    Task<HttpResponseMessage> GetRawAsync(string path, string? rangeHeader, CancellationToken cancellationToken);
    Task<(int StatusCode, byte[] Bytes, string ContentType)> PostBinaryAsync(string path, string rawJsonBody, CancellationToken cancellationToken);
}
