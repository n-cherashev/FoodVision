namespace FoodVision.Domain.Videos;

public sealed class CameraConfiguration
{
    public string Id { get; private set; } = null!;
    public string VenueId { get; private set; } = null!;
    public string CameraId { get; private set; } = null!;
    public string Code { get; private set; } = null!;
    public string Name { get; private set; } = null!;
    public string VenueName { get; private set; } = "";
    public string SourceType { get; private set; } = "mp4";
    public string StreamUrl { get; private set; } = "";
    public string VideoFilename { get; private set; } = "";
    public bool IsActive { get; private set; } = true;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    private CameraConfiguration() { }

    public CameraConfiguration(string venueId, string cameraId, string code, string name, string venueName,
        string sourceType, string streamUrl, string videoFilename, bool isActive)
    {
        Id = $"{venueId.Trim()}:{cameraId.Trim()}";
        VenueId = venueId.Trim();
        CameraId = cameraId.Trim();
        Code = code.Trim();
        Name = name.Trim();
        VenueName = venueName.Trim();
        SourceType = sourceType.Trim().ToLowerInvariant();
        StreamUrl = streamUrl.Trim();
        VideoFilename = videoFilename.Trim();
        IsActive = isActive;
        CreatedAt = UpdatedAt = DateTimeOffset.UtcNow;
    }

    public void Update(string code, string name, string venueName, string sourceType, string streamUrl,
        string videoFilename, bool isActive)
    {
        Code = code.Trim();
        Name = name.Trim();
        VenueName = venueName.Trim();
        SourceType = sourceType.Trim().ToLowerInvariant();
        StreamUrl = streamUrl.Trim();
        VideoFilename = videoFilename.Trim();
        IsActive = isActive;
        UpdatedAt = DateTimeOffset.UtcNow;
    }
}
