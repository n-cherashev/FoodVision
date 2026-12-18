using System.Text.Json;
using CSharpFunctionalExtensions;
using FoodVision.Application.Features.Reports.Abstractions;
using FoodVision.Application.Features.Reports.Models;
using FoodVision.Domain.Reports;
using FoodVision.Shared.Core.Abstractions;

namespace FoodVision.Application.Features.Reports.Commands.SaveSavedReport;

public sealed record SaveSavedReportCommand(SavedReportDto Report) : ICommand;

public sealed class SaveSavedReportHandler(ISavedReportRepository repository)
    : ICommandHandler<IReadOnlyList<SavedReportDto>, SaveSavedReportCommand>
{
    public async Task<Result<IReadOnlyList<SavedReportDto>, string>> Handle(
        SaveSavedReportCommand command,
        CancellationToken cancellationToken = default)
    {
        var report = command.Report;
        if (string.IsNullOrWhiteSpace(report.Id) || string.IsNullOrWhiteSpace(report.Name))
            return Result.Failure<IReadOnlyList<SavedReportDto>, string>("Report id and name are required.");
        if (report.Sheets.ValueKind is JsonValueKind.Undefined)
            return Result.Failure<IReadOnlyList<SavedReportDto>, string>("Report sheets are required.");

        var saved = await repository.Save(new SavedReport(
            report.Id.Trim(), report.Name.Trim(), report.Venue ?? string.Empty, report.Period ?? string.Empty,
            report.Created ?? string.Empty, report.Sheets.GetRawText()), cancellationToken);
        return Result.Success<IReadOnlyList<SavedReportDto>, string>(saved.Select(ReportMapper.ToDto).ToList());
    }
}
