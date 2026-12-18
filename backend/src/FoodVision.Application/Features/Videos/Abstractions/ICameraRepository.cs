using FoodVision.Domain.Videos;

namespace FoodVision.Application.Features.Videos.Abstractions;

public interface ICameraRepository
{
    Task<IReadOnlyList<CameraConfiguration>> List(string? venueId, CancellationToken cancellationToken);
    Task<CameraConfiguration?> Get(string venueId, string cameraId, CancellationToken cancellationToken);
    Task<CameraConfiguration> Save(CameraConfiguration camera, CancellationToken cancellationToken);
    Task<bool> Delete(string venueId, string cameraId, CancellationToken cancellationToken);
}
