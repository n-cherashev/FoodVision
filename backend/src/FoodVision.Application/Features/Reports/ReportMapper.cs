using System.Text.Json;
using FoodVision.Application.Features.Reports.Models;
using FoodVision.Domain.Reports;

namespace FoodVision.Application.Features.Reports;

internal static class ReportMapper
{
    public static SavedReportDto ToDto(SavedReport report) => new(
        report.Id,
        report.Name,
        report.Venue,
        report.Period,
        report.Created,
        JsonDocument.Parse(report.SheetsJson).RootElement.Clone());
}
