using FoodVision.Application.Features.Tables.Models;
using FoodVision.Domain.Tables;

namespace FoodVision.Application.Features.Tables;

public static class TableStateMapper
{
    public static TableSessionStateDto ToDto(this TableSessionState state)
    {
        return new TableSessionStateDto(
            state.SessionId,
            state.TableId,
            state.RestaurantId,
            state.HasPeople,
            state.PeopleCount,
            state.HasBelongings,
            state.IsOccupied,
            state.CleaningStatus.ToString(),
            state.VideoFreshness.ToString(),
            state.LastVideoPositionSeconds,
            state.LastVideoObservationTime,
            state.WasUsedInSession,
            state.Version,
            state.UpdatedAt);
    }

    public static TableEventDto ToDto(this TableEvent evt)
    {
        return new TableEventDto(
            evt.Id,
            evt.SessionId,
            evt.TableId,
            evt.EventType.ToString(),
            evt.Source.ToString(),
            evt.VideoPositionSeconds,
            evt.Timestamp,
            evt.Description,
            evt.ActionId,
            evt.Version,
            evt.CreatedAt,
            evt.ClipUrl);
    }
}
