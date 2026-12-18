using System.Globalization;
using System.Text.Json.Nodes;
using CSharpFunctionalExtensions;
using FoodVision.Api.Services;
using FoodVision.Shared.Core.Abstractions;
using FoodVision.Tables.Application.Features;
using FoodVision.Tables.Contracts;

namespace FoodVision.Api.Application.Cameras;

public sealed record CameraRequest(
    string VenueId,
    string CameraId,
    string? Code,
    string? Name,
    string? VenueName,
    string? SourceType,
    string? StreamUrl,
    string? VideoFilename,
    bool IsActive);

public sealed record CameraProxyResponse(int StatusCode, string Body);

public sealed record ListCamerasQuery(string? VenueId) : ICommand;

public sealed class ListCamerasHandler(PlatformStateStore stateStore, AnalyticsClient analyticsClient)
    : ICommandHandler<JsonNode, ListCamerasQuery>
{
    public async Task<Result<JsonNode, string>> Handle(ListCamerasQuery query, CancellationToken cancellationToken = default)
    {
        var configured = await stateStore.GetCamerasAsync(query.VenueId, cancellationToken);
        var analyticsData = await analyticsClient.GetCamerasAsync(cancellationToken);
        if (configured.Count == 0 && analyticsData is not null)
            return Result.Success<JsonNode, string>(analyticsData);

        var runtimeMap = new Dictionary<string, JsonNode>(StringComparer.Ordinal);
        if (analyticsData?["cameras"] is JsonArray cameras)
        {
            foreach (var camera in cameras.OfType<JsonObject>())
            {
                var venueId = camera["venueId"]?.GetValue<string>();
                var cameraId = camera["cameraId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(venueId) && !string.IsNullOrWhiteSpace(cameraId))
                    runtimeMap[$"{venueId}:{cameraId}"] = camera;
            }
        }

        var result = new JsonArray();
        foreach (var camera in configured)
        {
            runtimeMap.TryGetValue(camera.Id, out var runtime);
            result.Add(new JsonObject
            {
                ["id"] = camera.Id,
                ["venueId"] = camera.VenueId,
                ["venueName"] = string.IsNullOrWhiteSpace(camera.VenueName)
                    ? runtime?["venueName"]?.GetValue<string>() ?? camera.VenueId
                    : camera.VenueName,
                ["cameraId"] = camera.CameraId,
                ["code"] = camera.Code,
                ["name"] = camera.Name,
                ["sourceType"] = camera.SourceType,
                ["streamUrl"] = camera.StreamUrl,
                ["videoFilename"] = camera.VideoFilename,
                ["isActive"] = camera.IsActive,
                ["sessionId"] = $"{camera.VenueId}-{camera.CameraId}",
                ["status"] = runtime?["status"]?.GetValue<string>() ?? "idle",
                ["error"] = runtime?["error"]?.DeepClone(),
                ["videoTime"] = runtime?["videoTime"]?.GetValue<double>() ?? 0d,
                ["durationSeconds"] = runtime?["durationSeconds"]?.GetValue<double>() ?? 0d,
                ["fps"] = runtime?["fps"]?.GetValue<double>() ?? 25d,
                ["frameWidth"] = runtime?["frameWidth"]?.GetValue<int>() ?? 1280,
                ["frameHeight"] = runtime?["frameHeight"]?.GetValue<int>() ?? 720,
                ["zonesCount"] = runtime?["zonesCount"]?.GetValue<int>() ?? 0,
                ["dataFreshness"] = runtime?["dataFreshness"]?.GetValue<string>() ?? "NoData",
                ["qualityStatus"] = runtime?["qualityStatus"]?.GetValue<string>() ?? "unknown",
                ["qualityIssues"] = runtime?["qualityIssues"]?.DeepClone(),
                ["latestStatus"] = runtime?["latestStatus"]?.DeepClone(),
            });
        }
        return Result.Success<JsonNode, string>(new JsonObject { ["cameras"] = result });
    }
}

public sealed record SaveCameraCommand(CameraRequest Request, string? RouteVenueId = null, string? RouteCameraId = null) : ICommand;

public sealed class SaveCameraHandler(PlatformStateStore stateStore, AnalyticsClient analyticsClient)
    : ICommandHandler<CameraConfigDto, SaveCameraCommand>
{
    public async Task<Result<CameraConfigDto, string>> Handle(SaveCameraCommand command, CancellationToken cancellationToken = default)
    {
        var venueId = (command.RouteVenueId ?? command.Request.VenueId).Trim();
        var cameraId = (command.RouteCameraId ?? command.Request.CameraId).Trim();
        if (string.IsNullOrWhiteSpace(venueId) || string.IsNullOrWhiteSpace(cameraId))
            return Result.Failure<CameraConfigDto, string>("VenueId and CameraId are required.");

        var sourceType = (command.Request.SourceType ?? "mp4").Trim().ToLowerInvariant();
        if (sourceType is not ("mp4" or "rtsp" or "http"))
            return Result.Failure<CameraConfigDto, string>("SourceType must be 'mp4', 'rtsp', or 'http'.");
        if (sourceType is "rtsp" or "http" && string.IsNullOrWhiteSpace(command.Request.StreamUrl))
            return Result.Failure<CameraConfigDto, string>("StreamUrl is required for RTSP/HTTP cameras.");

        var camera = new CameraConfigDto(
            $"{venueId}:{cameraId}", venueId, cameraId,
            string.IsNullOrWhiteSpace(command.Request.Code) ? cameraId.ToUpperInvariant() : command.Request.Code.Trim(),
            string.IsNullOrWhiteSpace(command.Request.Name) ? cameraId : command.Request.Name.Trim(),
            command.Request.VenueName?.Trim() ?? "", sourceType,
            command.Request.StreamUrl?.Trim() ?? "", command.Request.VideoFilename?.Trim() ?? "", command.Request.IsActive);
        var saved = await stateStore.UpsertCameraAsync(camera, cancellationToken);
        await analyticsClient.ForwardJsonAsync(HttpMethod.Post, "/api/cameras", saved, cancellationToken);
        return Result.Success<CameraConfigDto, string>(saved);
    }
}

public sealed record DeleteCameraCommand(string VenueId, string CameraId) : ICommand;
public sealed class DeleteCameraHandler(PlatformStateStore stateStore, AnalyticsClient analyticsClient)
    : ICommandHandler<bool, DeleteCameraCommand>
{
    public async Task<Result<bool, string>> Handle(DeleteCameraCommand command, CancellationToken cancellationToken = default)
    {
        try
        {
            var path = $"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}";
            await analyticsClient.ForwardPostAsync($"{path}/stop", cancellationToken);
            await analyticsClient.ForwardJsonAsync(HttpMethod.Delete, path, null, cancellationToken);
        }
        catch { }
        var removed = await stateStore.DeleteCameraAsync(command.VenueId, command.CameraId, cancellationToken);
        return Result.Success<bool, string>(removed);
    }
}

public sealed record StartCameraCommand(string VenueId, string CameraId) : ICommand;
public sealed class StartCameraHandler(IDispatcher dispatcher, AnalyticsClient analyticsClient)
    : ICommandHandler<CameraProxyResponse, StartCameraCommand>
{
    public async Task<Result<CameraProxyResponse, string>> Handle(StartCameraCommand command, CancellationToken cancellationToken = default)
    {
        var zones = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(new(command.VenueId), cancellationToken);
        if (zones.IsFailure) return Result.Failure<CameraProxyResponse, string>(zones.Error);
        if (zones.Value.Count == 0) return Result.Failure<CameraProxyResponse, string>($"Configure table zones for restaurant '{command.VenueId}' before starting a camera.");
        var response = await analyticsClient.ForwardPostAsync($"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}/start", cancellationToken);
        return Result.Success<CameraProxyResponse, string>(new CameraProxyResponse(response.StatusCode, response.Body));
    }
}

public sealed record ForwardCameraCommand(string VenueId, string CameraId, string Operation, double? Time = null) : ICommand;
public sealed class ForwardCameraHandler(AnalyticsClient analyticsClient)
    : ICommandHandler<CameraProxyResponse, ForwardCameraCommand>
{
    public async Task<Result<CameraProxyResponse, string>> Handle(ForwardCameraCommand command, CancellationToken cancellationToken = default)
    {
        var time = command.Time.HasValue ? $"?time={command.Time.Value.ToString(CultureInfo.InvariantCulture)}" : "";
        var response = await analyticsClient.ForwardPostAsync($"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}/{command.Operation}{time}", cancellationToken);
        return Result.Success<CameraProxyResponse, string>(new CameraProxyResponse(response.StatusCode, response.Body));
    }
}
