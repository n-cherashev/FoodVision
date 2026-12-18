using FoodVision.Domain.Reports;

namespace FoodVision.Application.Features.Reports.Abstractions;

public interface ISavedReportRepository
{
    Task<IReadOnlyList<SavedReport>> GetRecent(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<SavedReport>> Save(SavedReport report, CancellationToken cancellationToken = default);
    Task<bool> Delete(string id, CancellationToken cancellationToken = default);
}
