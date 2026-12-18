using CSharpFunctionalExtensions;
using FoodVision.Application.Features.Reports.Abstractions;
using FoodVision.Application.Features.Reports.Models;
using FoodVision.Shared.Core.Abstractions;

namespace FoodVision.Application.Features.Reports.Queries.GetSavedReports;

public sealed record GetSavedReportsQuery : ICommand;

public sealed class GetSavedReportsHandler(ISavedReportRepository repository)
    : ICommandHandler<IReadOnlyList<SavedReportDto>, GetSavedReportsQuery>
{
    public async Task<Result<IReadOnlyList<SavedReportDto>, string>> Handle(
        GetSavedReportsQuery query,
        CancellationToken cancellationToken = default)
    {
        var reports = await repository.GetRecent(cancellationToken);
        return Result.Success<IReadOnlyList<SavedReportDto>, string>(reports.Select(ReportMapper.ToDto).ToList());
    }
}
