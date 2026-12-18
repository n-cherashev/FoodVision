using FoodVision.Application.Features.Videos.Abstractions;
using FoodVision.Domain.Videos;
using Microsoft.EntityFrameworkCore;

namespace FoodVision.Infrastructure.Persistence.Repositories;

public sealed class CameraRepository(FoodVisionDbContext dbContext) : ICameraRepository
{
    public async Task<IReadOnlyList<CameraConfiguration>> List(string? venueId, CancellationToken cancellationToken) =>
        await dbContext.CameraConfigurations.Where(c => string.IsNullOrWhiteSpace(venueId) || c.VenueId == venueId).OrderBy(c => c.VenueId).ThenBy(c => c.CameraId).ToListAsync(cancellationToken);
    public Task<CameraConfiguration?> Get(string venueId, string cameraId, CancellationToken cancellationToken) => dbContext.CameraConfigurations.SingleOrDefaultAsync(c => c.VenueId == venueId && c.CameraId == cameraId, cancellationToken);
    public async Task<CameraConfiguration> Save(CameraConfiguration camera, CancellationToken cancellationToken)
    {
        if (dbContext.Entry(camera).State == EntityState.Detached) await dbContext.CameraConfigurations.AddAsync(camera, cancellationToken);
        await dbContext.SaveChangesAsync(cancellationToken);
        return camera;
    }
    public async Task<bool> Delete(string venueId, string cameraId, CancellationToken cancellationToken)
    {
        var camera = await Get(venueId, cameraId, cancellationToken);
        if (camera is null) return false;
        dbContext.CameraConfigurations.Remove(camera);
        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }
}
