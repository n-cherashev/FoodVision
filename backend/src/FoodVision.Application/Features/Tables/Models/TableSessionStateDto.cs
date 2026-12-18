namespace FoodVision.Application.Features.Tables.Models;

public sealed record TableSessionStateDto(
    string SessionId,
    string TableId,
    string RestaurantId,
    bool HasPeople,
    int PeopleCount,
    bool HasBelongings,
    bool IsOccupied,
    string CleaningStatus,
    string VideoFreshness,
    double? LastVideoPositionSeconds,
    DateTimeOffset? LastVideoObservationTime,
    bool WasUsedInSession,
    long Version,
    DateTimeOffset UpdatedAt);

public sealed record TableEventDto(
    Guid Id,
    string SessionId,
    string TableId,
    string EventType,
    string Source,
    double? VideoPositionSeconds,
    DateTimeOffset Timestamp,
    string Description,
    string? ActionId,
    long Version,
    DateTimeOffset CreatedAt,
    string? ClipUrl = null);
