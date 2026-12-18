using FoodVision.Domain.Tables;

namespace FoodVision.Application.Features.Tables.Abstractions;

public interface ITableZoneRepository
{
    Task<IReadOnlyList<TableZone>> GetAll(string restaurantId = "default", CancellationToken cancellationToken = default);
    Task SaveAll(IEnumerable<TableZone> zones, string restaurantId = "default", CancellationToken cancellationToken = default);
}
