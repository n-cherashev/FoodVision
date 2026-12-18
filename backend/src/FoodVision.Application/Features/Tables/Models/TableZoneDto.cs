namespace FoodVision.Application.Features.Tables.Models;

public sealed record TablePointDto(double X, double Y);

public sealed record TableZoneDto(
    string Id,
    string Name,
    int Capacity,
    IReadOnlyList<TablePointDto> DisplayPolygon,
    IReadOnlyList<TablePointDto> CountingPolygon,
    bool IsActive = true,
    string ZoneType = "table",
    string? Role = null,
    string? CameraId = null);
