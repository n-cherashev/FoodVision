using CSharpFunctionalExtensions;
using FoodVision.Shared.Core.Abstractions;
using FoodVision.Application.Features.Tables.Abstractions;
using FoodVision.Application.Features.Tables.Models;
using FoodVision.Domain.Tables;

namespace FoodVision.Application.Features.Tables;

public sealed record GetTableZonesQuery(string RestaurantId = "default") : ICommand;

public sealed class GetTableZonesHandler(ITableZoneRepository repository)
    : ICommandHandler<IReadOnlyList<TableZoneDto>, GetTableZonesQuery>
{
    public async Task<Result<IReadOnlyList<TableZoneDto>, string>> Handle(
        GetTableZonesQuery query,
        CancellationToken cancellationToken = default)
    {
        var zones = await repository.GetAll(query.RestaurantId, cancellationToken);
        var dtos = zones.Select(z => new TableZoneDto(
            z.Id,
            z.Name,
            z.Capacity,
            z.Geometry.DisplayPolygon.Select(p => new TablePointDto(p.X, p.Y)).ToList(),
            z.Geometry.CountingPolygon.Select(p => new TablePointDto(p.X, p.Y)).ToList(),
            z.IsActive,
            z.ZoneType,
            z.Role,
            z.CameraId
        )).ToList();

        return Result.Success<IReadOnlyList<TableZoneDto>, string>(dtos);
    }
}

public sealed record SaveTableZonesCommand(
    IReadOnlyList<TableZoneDto> Zones,
    string RestaurantId = "default") : ICommand;

public sealed class SaveTableZonesHandler(ITableZoneRepository repository)
    : ICommandHandler<IReadOnlyList<TableZoneDto>, SaveTableZonesCommand>
{
    public async Task<Result<IReadOnlyList<TableZoneDto>, string>> Handle(
        SaveTableZonesCommand command,
        CancellationToken cancellationToken = default)
    {
        var entities = command.Zones.Select(dto =>
        {
            var rawId = string.IsNullOrWhiteSpace(dto.Id) ? dto.Name : dto.Id;
            var scopedId = command.RestaurantId != "default" && !rawId.Contains(':')
                ? $"{command.RestaurantId}:{rawId}"
                : rawId;
            return new TableZone(
                scopedId,
                dto.Name,
                dto.Capacity,
                new TableGeometry(
                    dto.DisplayPolygon.Select(p => new TablePoint(p.X, p.Y)).ToList(),
                    dto.CountingPolygon.Select(p => new TablePoint(p.X, p.Y)).ToList()
                ),
                command.RestaurantId,
                dto.ZoneType,
                dto.Role,
                dto.CameraId
            );
        }).ToList();

        await repository.SaveAll(entities, command.RestaurantId, cancellationToken);

        var resultDtos = entities.Select(z => new TableZoneDto(
            z.Id,
            z.Name,
            z.Capacity,
            z.Geometry.DisplayPolygon.Select(p => new TablePointDto(p.X, p.Y)).ToList(),
            z.Geometry.CountingPolygon.Select(p => new TablePointDto(p.X, p.Y)).ToList(),
            z.IsActive,
            z.ZoneType,
            z.Role,
            z.CameraId
        )).ToList();

        return Result.Success<IReadOnlyList<TableZoneDto>, string>(resultDtos);
    }
}
