using System.Text.Json.Serialization;

namespace FoodVision.Domain.Tables;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum DataFreshness
{
    NoData,
    Stale,
    Fresh
}
