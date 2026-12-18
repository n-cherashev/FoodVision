namespace FoodVision.Domain.Tables;

public enum TableEventType
{
    PeopleArrived,
    PeopleLeft,
    ItemsPlaced,
    ItemsRemoved,
    OccupancyChanged,
    CleaningRequired,
    CleaningConfirmed,
    FreshnessChanged,
    ServiceStarted,
    StaffApproached,
    SlaOverdue,
    CleaningStarted,
    CleaningCompleted,
    PostUnattended,
    BreakExceeded,
    PhoneUsageDetected,
    CameraQualityAlert
}

public enum TableEventSource
{
    VideoAnalytics,
    Manual
}
