using CSharpFunctionalExtensions;

namespace FoodVision.Domain.Tables;

public sealed record VideoObservationEvent(
    string EventType,
    double VideoPositionSeconds,
    string Description,
    string? ClipUrl = null);

public sealed class TableSessionState
{
    private readonly List<TableEvent> _uncommittedEvents = new();
    private readonly HashSet<string> _handledActionIds = new();

    public string SessionId { get; private set; } = null!;
    public string TableId { get; private set; } = null!;
    public string RestaurantId { get; private set; } = null!;

    public bool HasPeople { get; private set; }
    public int PeopleCount { get; private set; }
    public bool HasBelongings { get; private set; }
    public bool IsOccupied { get; private set; }

    public TableCleaningStatus CleaningStatus { get; private set; }
    public DataFreshness VideoFreshness { get; private set; }

    public double? LastVideoPositionSeconds { get; private set; }
    public DateTimeOffset? LastVideoObservationTime { get; private set; }

    public bool WasUsedInSession { get; private set; }
    public long Version { get; private set; }
    public DateTimeOffset UpdatedAt { get; private set; }

    public IReadOnlyList<TableEvent> UncommittedEvents => _uncommittedEvents.AsReadOnly();
    public IReadOnlyCollection<string> HandledActionIds => _handledActionIds;

    private TableSessionState() { }

    private TableSessionState(string sessionId, string tableId, string restaurantId)
    {
        SessionId = sessionId;
        TableId = tableId;
        RestaurantId = restaurantId;

        HasPeople = false;
        PeopleCount = 0;
        HasBelongings = false;
        IsOccupied = false;

        CleaningStatus = TableCleaningStatus.Unknown;
        VideoFreshness = DataFreshness.NoData;

        WasUsedInSession = false;
        Version = 1;
        UpdatedAt = DateTimeOffset.UtcNow;
    }

    public static Result<TableSessionState, string> Create(
        string sessionId,
        string tableId,
        string restaurantId = "default")
    {
        if (string.IsNullOrWhiteSpace(sessionId))
            return Result.Failure<TableSessionState, string>("Идентификатор сессии не может быть пустым.");
        if (string.IsNullOrWhiteSpace(tableId))
            return Result.Failure<TableSessionState, string>("Идентификатор стола не может быть пустым.");
        if (string.IsNullOrWhiteSpace(restaurantId))
            return Result.Failure<TableSessionState, string>("Идентификатор ресторана не может быть пустым.");

        return Result.Success<TableSessionState, string>(new TableSessionState(
            sessionId.Trim(),
            tableId.Trim(),
            restaurantId.Trim()));
    }

    public UnitResult<string> ApplyVideoObservation(
        bool? hasPeople,
        int? peopleCount,
        bool? hasBelongings,
        DataFreshness freshness,
        double videoPositionSeconds,
        DateTimeOffset timestamp,
        string? actionId = null,
        string? serviceState = null,
        IReadOnlyList<VideoObservationEvent>? serviceEvents = null)
    {
        if (!double.IsFinite(videoPositionSeconds) || videoPositionSeconds < 0)
            return UnitResult.Failure<string>("Позиция видео должна быть неотрицательным конечным числом.");

        if (actionId != null && _handledActionIds.Contains(actionId))
            return UnitResult.Success<string>();

        if (freshness != DataFreshness.Fresh)
        {
            if (VideoFreshness != freshness)
            {
                var previousFreshness = VideoFreshness;
                VideoFreshness = freshness;
                UpdatedAt = timestamp;
                RecordEvent(TableEventType.FreshnessChanged, TableEventSource.VideoAnalytics,
                    videoPositionSeconds, timestamp,
                    $"Актуальность данных видеоаналитики изменилась: {FormatFreshnessRu(previousFreshness)} → {FormatFreshnessRu(freshness)}", null);
                Version++;
            }
            if (actionId != null) _handledActionIds.Add(actionId);
            return UnitResult.Success<string>();
        }

        var newHasPeople = hasPeople ?? false;
        var newCount = peopleCount ?? (newHasPeople ? 1 : 0);
        if (newCount < 0)
            return UnitResult.Failure<string>("Количество гостей не может быть отрицательным.");
        if (newHasPeople && newCount == 0)
            return UnitResult.Failure<string>("При наличии гостей их количество должно быть больше нуля.");

        var newHasBelongings = hasBelongings ?? false;

        if (VideoFreshness != DataFreshness.Fresh)
        {
            var previousFreshness = VideoFreshness;
            VideoFreshness = DataFreshness.Fresh;
            RecordEvent(TableEventType.FreshnessChanged, TableEventSource.VideoAnalytics,
                videoPositionSeconds, timestamp,
                $"Актуальность данных видеоаналитики восстановлена: {FormatFreshnessRu(previousFreshness)} → актуальны", null);
        }

        LastVideoPositionSeconds = videoPositionSeconds;
        LastVideoObservationTime = timestamp;
        UpdatedAt = timestamp;

        if (newHasPeople != HasPeople)
        {
            RecordEvent(newHasPeople ? TableEventType.PeopleArrived : TableEventType.PeopleLeft,
                TableEventSource.VideoAnalytics, videoPositionSeconds, timestamp,
                newHasPeople ? $"Гости сели за стол (человек: {newCount})" : "Гости покинули стол",
                actionId != null ? $"{actionId}:people" : null);
        }
        HasPeople = newHasPeople;
        PeopleCount = newCount;

        if (newHasBelongings != HasBelongings)
        {
            RecordEvent(newHasBelongings ? TableEventType.ItemsPlaced : TableEventType.ItemsRemoved,
                TableEventSource.VideoAnalytics, videoPositionSeconds, timestamp,
                newHasBelongings ? "На столе оставлены вещи" : "Вещи со стола убраны",
                actionId != null ? $"{actionId}:items" : null);
        }
        HasBelongings = newHasBelongings;

        var eventsBefore = _uncommittedEvents.Count;
        RecalculateOccupancy(videoPositionSeconds, timestamp, TableEventSource.VideoAnalytics);
        var cleaningRequiredRecorded = _uncommittedEvents
            .Skip(eventsBefore)
            .Any(e => e.EventType == TableEventType.CleaningRequired);

        if (!string.IsNullOrWhiteSpace(serviceState))
        {
            var normalized = serviceState.Trim().ToLowerInvariant();
            if (!IsOccupied)
            {
                if (normalized is "needs_cleaning" or "cleaning")
                {
                    CleaningStatus = TableCleaningStatus.NeedsCleaning;
                }
                else if (normalized == "available")
                {
                    CleaningStatus = TableCleaningStatus.Ready;
                }
            }
        }

        if (serviceEvents is { Count: > 0 })
        {
            foreach (var svcEvt in serviceEvents)
            {
                if (!Enum.TryParse<TableEventType>(svcEvt.EventType, ignoreCase: true, out var parsedType))
                    continue;
                if (parsedType == TableEventType.CleaningRequired && cleaningRequiredRecorded)
                    continue;
                RecordEvent(
                    parsedType,
                    TableEventSource.VideoAnalytics,
                    svcEvt.VideoPositionSeconds,
                    timestamp,
                    svcEvt.Description,
                    null,
                    svcEvt.ClipUrl);
            }
        }

        if (actionId != null) _handledActionIds.Add(actionId);
        Version++;
        return UnitResult.Success<string>();
    }

    public UnitResult<string> ConfirmCleaning(
        double videoPositionSeconds,
        DateTimeOffset timestamp,
        string? actionId = null)
    {
        if (!double.IsFinite(videoPositionSeconds) || videoPositionSeconds < 0)
            return UnitResult.Failure<string>("Позиция видео должна быть неотрицательным конечным числом.");

        if (actionId != null && _handledActionIds.Contains(actionId))
            return UnitResult.Success<string>();

        if (CleaningStatus == TableCleaningStatus.Ready)
        {
            if (actionId != null) _handledActionIds.Add(actionId);
            return UnitResult.Success<string>();
        }

        if (IsOccupied)
            return UnitResult.Failure<string>("Нельзя подтвердить окончание уборки: стол занят.");

        if (VideoFreshness != DataFreshness.Fresh)
            return UnitResult.Failure<string>("Нельзя подтвердить окончание уборки: данные видеоаналитики отсутствуют или устарели.");


        CleaningStatus = TableCleaningStatus.Ready;
        UpdatedAt = timestamp;

        RecordEvent(TableEventType.CleaningConfirmed, TableEventSource.Manual,
            videoPositionSeconds, timestamp,
            "Окончание уборки стола подтверждено пользователем вручную", actionId);

        if (actionId != null) _handledActionIds.Add(actionId);
        Version++;
        return UnitResult.Success<string>();
    }

    public void ClearUncommittedEvents() => _uncommittedEvents.Clear();

    public void LoadHandledActions(IEnumerable<string> actionIds)
    {
        foreach (var id in actionIds)
            _handledActionIds.Add(id);
    }

    private void RecalculateOccupancy(
        double? videoPosition,
        DateTimeOffset timestamp,
        TableEventSource source)
    {

        var previouslyOccupied = IsOccupied;
        var currentlyOccupied = HasPeople || HasBelongings;
        IsOccupied = currentlyOccupied;

        if (currentlyOccupied)
        {
            WasUsedInSession = true;
            if (!previouslyOccupied)
            {
                RecordEvent(TableEventType.OccupancyChanged, source, videoPosition, timestamp,
                    "Стол занят (есть люди, вещи или открытый заказ)", null);
            }
        }
        else
        {
            if (previouslyOccupied)
            {
                RecordEvent(TableEventType.OccupancyChanged, source, videoPosition, timestamp,
                    "Стол освободился (нет людей, вещей и открытых заказов)", null);

                CleaningStatus = TableCleaningStatus.NeedsCleaning;
                RecordEvent(TableEventType.CleaningRequired, source, videoPosition, timestamp,
                    "Стол освобождён после использования и требует уборки", null);
            }
        }
    }

    private static string FormatFreshnessRu(DataFreshness freshness) => freshness switch
    {
        DataFreshness.Fresh => "актуальны",
        DataFreshness.Stale => "устарели",
        _ => "нет данных",
    };

    private void RecordEvent(
        TableEventType eventType,
        TableEventSource source,
        double? videoPositionSeconds,
        DateTimeOffset timestamp,
        string description,
        string? actionId,
        string? clipUrl = null)
    {
        var evtResult = TableEvent.Create(
            Guid.NewGuid(),
            SessionId,
            TableId,
            eventType,
            source,
            videoPositionSeconds,
            timestamp,
            description,
            actionId,
            Version,
            clipUrl);

        if (evtResult.IsSuccess)
        {
            _uncommittedEvents.Add(evtResult.Value);
        }
    }
}
