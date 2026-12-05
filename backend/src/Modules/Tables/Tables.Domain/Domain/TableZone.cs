namespace FoodVision.Tables.Domain;

public sealed class TableZone
{
    public string Id { get; private set; } = null!;
    public string RestaurantId { get; private set; } = "default";
    public string Name { get; private set; } = null!;
    public int Capacity { get; private set; } = 4;
    public TableGeometry Geometry { get; private set; } = null!;
    public string ZoneType { get; private set; } = "table";
    public string? Role { get; private set; }
    public string? CameraId { get; private set; }
    public bool IsActive { get; private set; } = true;
    public DateTimeOffset CreatedAt { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    private TableZone() { }

    public TableZone(
        string id,
        string name,
        int capacity,
        TableGeometry geometry,
        string restaurantId = "default",
        string zoneType = "table",
        string? role = null,
        string? cameraId = null)
    {
        Id = id;
        Name = name;
        Capacity = capacity;
        Geometry = geometry;
        RestaurantId = restaurantId;
        ZoneType = string.IsNullOrWhiteSpace(zoneType) ? "table" : zoneType.Trim().ToLowerInvariant();
        Role = string.IsNullOrWhiteSpace(role) ? null : role.Trim();
        CameraId = string.IsNullOrWhiteSpace(cameraId) ? null : cameraId.Trim();
        IsActive = true;
        CreatedAt = DateTimeOffset.UtcNow;
        UpdatedAt = DateTimeOffset.UtcNow;
    }

    public void Update(
        string name,
        int capacity,
        TableGeometry geometry,
        bool isActive = true,
        string? zoneType = null,
        string? role = null,
        string? cameraId = null)
    {
        Name = name;
        Capacity = capacity;
        Geometry = geometry;
        IsActive = isActive;
        if (!string.IsNullOrWhiteSpace(zoneType))
            ZoneType = zoneType.Trim().ToLowerInvariant();
        Role = string.IsNullOrWhiteSpace(role) ? null : role.Trim();
        CameraId = string.IsNullOrWhiteSpace(cameraId) ? null : cameraId.Trim();
        UpdatedAt = DateTimeOffset.UtcNow;
    }
}
