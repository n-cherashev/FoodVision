namespace FoodVision.Tables.Domain;

public enum TableEventType
{
    PeopleArrived,
    PeopleLeft,
    ItemsPlaced,
    ItemsRemoved,
    OrderOpened,
    OrderPaid,
    OrderClosed,
    OrderCancelled,
    OrderTransferred,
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
    Orders,
    Manual
}
