namespace FoodVision.Application.Features.Videos.Models;

public sealed record CameraDto(
    string Id, string VenueId, string CameraId, string Code, string Name, string VenueName,
    string SourceType, string StreamUrl, string VideoFilename, bool IsActive);

public sealed record CameraRuntimeResponse(int StatusCode, string Body);
