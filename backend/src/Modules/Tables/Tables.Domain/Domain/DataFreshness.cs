using System.Text.Json.Serialization;

namespace FoodVision.Tables.Domain;

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum DataFreshness
{
    NoData,
    Stale,
    Fresh
}
