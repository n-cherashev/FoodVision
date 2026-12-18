using System.Text.Json;

namespace FoodVision.Application.Features.Reports.Models;

public sealed record SavedReportDto(
    string Id,
    string Name,
    string Venue,
    string Period,
    string Created,
    JsonElement Sheets);
