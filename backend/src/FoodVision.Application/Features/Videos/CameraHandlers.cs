using System.Globalization;
using System.Text.Json.Nodes;
using CSharpFunctionalExtensions;
using FoodVision.Application.Abstractions.Analytics;
using FoodVision.Application.Features.Tables;
using FoodVision.Application.Features.Tables.Models;
using FoodVision.Application.Features.Videos.Abstractions;
using FoodVision.Application.Features.Videos.Models;
using FoodVision.Domain.Videos;
using FoodVision.Shared.Core.Abstractions;

namespace FoodVision.Application.Features.Videos;

public sealed record ListCamerasQuery(string? VenueId) : ICommand;
public sealed record SaveCameraCommand(CameraDto Camera) : ICommand;
public sealed record DeleteCameraCommand(string VenueId, string CameraId) : ICommand;
public sealed record StartCameraCommand(string VenueId, string CameraId) : ICommand;
public sealed record ForwardCameraCommand(string VenueId, string CameraId, string Operation, double? Time = null) : ICommand;

public sealed class ListCamerasHandler(ICameraRepository repository, IAnalyticsClient analytics)
    : ICommandHandler<JsonNode, ListCamerasQuery>
{
    public async Task<Result<JsonNode, string>> Handle(ListCamerasQuery query, CancellationToken cancellationToken = default)
    {
        var configured = await repository.List(query.VenueId, cancellationToken);
        var runtime = await analytics.GetCamerasAsync(cancellationToken);
        if (configured.Count == 0 && runtime is not null) return Result.Success<JsonNode, string>(runtime);
        var runtimeMap = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        if (runtime?["cameras"] is JsonArray nodes)
            foreach (var node in nodes.OfType<JsonObject>())
            {
                var venue = node["venueId"]?.GetValue<string>();
                var camera = node["cameraId"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(venue) && !string.IsNullOrWhiteSpace(camera)) runtimeMap[$"{venue}:{camera}"] = node;
            }
        var cameras = new JsonArray();
        foreach (var camera in configured)
        {
            runtimeMap.TryGetValue(camera.Id, out var state);
            cameras.Add(new JsonObject
            {
                ["id"] = camera.Id, ["venueId"] = camera.VenueId, ["venueName"] = string.IsNullOrWhiteSpace(camera.VenueName) ? state?["venueName"]?.GetValue<string>() ?? camera.VenueId : camera.VenueName,
                ["cameraId"] = camera.CameraId, ["code"] = camera.Code, ["name"] = camera.Name, ["sourceType"] = camera.SourceType,
                ["streamUrl"] = camera.StreamUrl, ["videoFilename"] = camera.VideoFilename, ["isActive"] = camera.IsActive,
                ["sessionId"] = $"{camera.VenueId}-{camera.CameraId}", ["status"] = state?["status"]?.GetValue<string>() ?? "idle",
                ["error"] = state?["error"]?.DeepClone(), ["videoTime"] = state?["videoTime"]?.GetValue<double>() ?? 0d,
                ["durationSeconds"] = state?["durationSeconds"]?.GetValue<double>() ?? 0d, ["fps"] = state?["fps"]?.GetValue<double>() ?? 25d,
                ["frameWidth"] = state?["frameWidth"]?.GetValue<int>() ?? 1280, ["frameHeight"] = state?["frameHeight"]?.GetValue<int>() ?? 720,
                ["zonesCount"] = state?["zonesCount"]?.GetValue<int>() ?? 0, ["dataFreshness"] = state?["dataFreshness"]?.GetValue<string>() ?? "NoData",
                ["qualityStatus"] = state?["qualityStatus"]?.GetValue<string>() ?? "unknown", ["qualityIssues"] = state?["qualityIssues"]?.DeepClone(), ["latestStatus"] = state?["latestStatus"]?.DeepClone()
            });
        }
        return Result.Success<JsonNode, string>(new JsonObject { ["cameras"] = cameras });
    }
}

public sealed class SaveCameraHandler(ICameraRepository repository, IAnalyticsClient analytics)
    : ICommandHandler<CameraDto, SaveCameraCommand>
{
    public async Task<Result<CameraDto, string>> Handle(SaveCameraCommand command, CancellationToken cancellationToken = default)
    {
        var dto = command.Camera;
        if (string.IsNullOrWhiteSpace(dto.VenueId) || string.IsNullOrWhiteSpace(dto.CameraId)) return Result.Failure<CameraDto, string>("VenueId and CameraId are required.");
        var type = string.IsNullOrWhiteSpace(dto.SourceType) ? "mp4" : dto.SourceType.Trim().ToLowerInvariant();
        if (type is not ("mp4" or "rtsp" or "http")) return Result.Failure<CameraDto, string>("SourceType must be 'mp4', 'rtsp', or 'http'.");
        if (type is "rtsp" or "http" && string.IsNullOrWhiteSpace(dto.StreamUrl)) return Result.Failure<CameraDto, string>("StreamUrl is required for RTSP/HTTP cameras.");
        var entity = await repository.Get(dto.VenueId, dto.CameraId, cancellationToken);
        if (entity is null) entity = new CameraConfiguration(dto.VenueId, dto.CameraId, string.IsNullOrWhiteSpace(dto.Code) ? dto.CameraId.ToUpperInvariant() : dto.Code, string.IsNullOrWhiteSpace(dto.Name) ? dto.CameraId : dto.Name, dto.VenueName, type, dto.StreamUrl, dto.VideoFilename, dto.IsActive);
        else entity.Update(string.IsNullOrWhiteSpace(dto.Code) ? dto.CameraId.ToUpperInvariant() : dto.Code, string.IsNullOrWhiteSpace(dto.Name) ? dto.CameraId : dto.Name, dto.VenueName, type, dto.StreamUrl, dto.VideoFilename, dto.IsActive);
        entity = await repository.Save(entity, cancellationToken);
        var saved = ToDto(entity);
        await analytics.ForwardJsonAsync(HttpMethod.Post, "/api/cameras", saved, cancellationToken);
        return Result.Success<CameraDto, string>(saved);
    }

    internal static CameraDto ToDto(CameraConfiguration camera) => new(camera.Id, camera.VenueId, camera.CameraId, camera.Code, camera.Name, camera.VenueName, camera.SourceType, camera.StreamUrl, camera.VideoFilename, camera.IsActive);
}

public sealed class DeleteCameraHandler(ICameraRepository repository, IAnalyticsClient analytics) : ICommandHandler<bool, DeleteCameraCommand>
{
    public async Task<Result<bool, string>> Handle(DeleteCameraCommand command, CancellationToken cancellationToken = default)
    {
        var path = $"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}";
        try { await analytics.ForwardPostAsync($"{path}/stop", cancellationToken); await analytics.ForwardJsonAsync(HttpMethod.Delete, path, null, cancellationToken); } catch { }
        return Result.Success<bool, string>(await repository.Delete(command.VenueId, command.CameraId, cancellationToken));
    }
}

public sealed class StartCameraHandler(IDispatcher dispatcher, IAnalyticsClient analytics) : ICommandHandler<CameraRuntimeResponse, StartCameraCommand>
{
    public async Task<Result<CameraRuntimeResponse, string>> Handle(StartCameraCommand command, CancellationToken cancellationToken = default)
    {
        var zones = await dispatcher.Send<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>(new(command.VenueId), cancellationToken);
        if (zones.IsFailure) return Result.Failure<CameraRuntimeResponse, string>(zones.Error);
        if (zones.Value.Count == 0) return Result.Failure<CameraRuntimeResponse, string>($"Configure table zones for restaurant '{command.VenueId}' before starting a camera.");
        var response = await analytics.ForwardPostAsync($"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}/start", cancellationToken);
        return Result.Success<CameraRuntimeResponse, string>(new(response.StatusCode, response.Body));
    }
}

public sealed class ForwardCameraHandler(IAnalyticsClient analytics) : ICommandHandler<CameraRuntimeResponse, ForwardCameraCommand>
{
    public async Task<Result<CameraRuntimeResponse, string>> Handle(ForwardCameraCommand command, CancellationToken cancellationToken = default)
    {
        var time = command.Time.HasValue ? $"?time={command.Time.Value.ToString(CultureInfo.InvariantCulture)}" : "";
        var response = await analytics.ForwardPostAsync($"/api/cameras/{Uri.EscapeDataString(command.VenueId)}/{Uri.EscapeDataString(command.CameraId)}/{command.Operation}{time}", cancellationToken);
        return Result.Success<CameraRuntimeResponse, string>(new(response.StatusCode, response.Body));
    }
}
