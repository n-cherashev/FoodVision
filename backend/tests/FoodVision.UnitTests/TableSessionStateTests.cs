using FoodVision.Orders.Contracts;
using FoodVision.Tables.Domain;
using Xunit;

namespace FoodVision.UnitTests;

public sealed class TableSessionStateTests
{
    [Fact]
    public void BelongingsKeepTableOccupiedWhenNoPeopleSeated()
    {
        var state = TableSessionState.Create("pat-hall-01", "T-01", "pat").Value;
        var now = DateTimeOffset.UtcNow;

        var res = state.ApplyVideoObservation(
            hasPeople: false,
            peopleCount: 0,
            hasBelongings: true,
            freshness: DataFreshness.Fresh,
            videoPositionSeconds: 12.0,
            timestamp: now);

        Assert.True(res.IsSuccess);
        Assert.True(state.HasBelongings);
        Assert.True(state.IsOccupied);
        Assert.Equal(DataFreshness.Fresh, state.VideoFreshness);
    }

    [Fact]
    public void ConfirmCleaningRejectsWhenOccupiedOrStaleOrMissingOrders()
    {
        var state = TableSessionState.Create("pat-hall-01", "T-01", "pat").Value;
        var now = DateTimeOffset.UtcNow;

        // Fresh video with belongings -> occupied -> rejected
        state.ApplyVideoObservation(false, 0, true, DataFreshness.Fresh, 5.0, now);
        var occRes = state.ConfirmCleaning(6.0, now.AddSeconds(1));
        Assert.True(occRes.IsFailure);
        Assert.Contains("занят", occRes.Error);

        // Belongings removed, video fresh, orders NoData -> rejected by domain
        state.ApplyVideoObservation(false, 0, false, DataFreshness.Fresh, 10.0, now.AddSeconds(5));
        Assert.Equal(TableCleaningStatus.NeedsCleaning, state.CleaningStatus);
        var noOrdersRes = state.ConfirmCleaning(11.0, now.AddSeconds(6));
        Assert.True(noOrdersRes.IsFailure);
        Assert.Contains("заказ", noOrdersRes.Error);

        // Stale video -> rejected
        state.ApplyVideoObservation(null, null, null, DataFreshness.Stale, 12.0, now.AddSeconds(7));
        var staleRes = state.ConfirmCleaning(13.0, now.AddSeconds(8));
        Assert.True(staleRes.IsFailure);
        Assert.Contains("видеоаналитики", staleRes.Error);

        // When both video and orders are Fresh and table is free -> succeeds
        state.ApplyVideoObservation(false, 0, false, DataFreshness.Fresh, 14.0, now.AddSeconds(9));
        state.ApplyOrderSnapshot(new OrdersSnapshot("pat-hall-01", [], now.AddSeconds(9), 1), DataFreshness.Fresh, now.AddSeconds(9));
        var okRes = state.ConfirmCleaning(15.0, now.AddSeconds(10));
        Assert.True(okRes.IsSuccess);
        Assert.Equal(TableCleaningStatus.Ready, state.CleaningStatus);
    }

    [Fact]
    public void ApplyVideoObservationRecordsServiceEventsAndCleaningReady()
    {
        var state = TableSessionState.Create("pok-hall-01", "T-05", "pok").Value;
        var now = DateTimeOffset.UtcNow;

        var res = state.ApplyVideoObservation(
            hasPeople: false,
            peopleCount: 0,
            hasBelongings: false,
            freshness: DataFreshness.Fresh,
            videoPositionSeconds: 9.0,
            timestamp: now,
            serviceState: "available",
            serviceEvents:
            [
                new VideoObservationEvent("CleaningCompleted", 9.0, "Посуда отсутствует", "/api/clips/c1.mp4")
            ]);

        Assert.True(res.IsSuccess);
        Assert.Equal(TableCleaningStatus.Ready, state.CleaningStatus);
        var evt = Assert.Single(state.UncommittedEvents, e => e.EventType == TableEventType.CleaningCompleted);
        Assert.Equal("/api/clips/c1.mp4", evt.ClipUrl);
    }

    [Fact]
    public void FreshnessChangedDescriptionsAreWrittenInRussian()
    {
        var state = TableSessionState.Create("pok-hall-01", "T-04", "pok").Value;
        var now = DateTimeOffset.UtcNow;

        state.ApplyVideoObservation(false, 0, false, DataFreshness.Fresh, 1.0, now);
        state.ApplyVideoObservation(null, null, null, DataFreshness.Stale, 2.0, now.AddSeconds(1));

        var freshnessEvents = state.UncommittedEvents
            .Where(e => e.EventType == TableEventType.FreshnessChanged)
            .ToList();
        Assert.Equal(2, freshnessEvents.Count);
        Assert.All(freshnessEvents, e =>
        {
            Assert.DoesNotContain("NoData", e.Description);
            Assert.DoesNotContain("Stale", e.Description);
            Assert.DoesNotContain("Fresh", e.Description);
        });
    }
}
