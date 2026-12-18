using FoodVision.Application.Features.Reports.Abstractions;
using FoodVision.Domain.Reports;
using Microsoft.EntityFrameworkCore;

namespace FoodVision.Infrastructure.Persistence.Repositories;

public sealed class SavedReportRepository(FoodVisionDbContext dbContext) : ISavedReportRepository
{
    private const int MaxReports = 10;

    public async Task<IReadOnlyList<SavedReport>> GetRecent(CancellationToken cancellationToken = default) =>
        await dbContext.SavedReports
            .AsNoTracking()
            .OrderByDescending(report => report.CreatedAt)
            .Take(MaxReports)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<SavedReport>> Save(SavedReport report, CancellationToken cancellationToken = default)
    {
        var exists = await dbContext.SavedReports.AnyAsync(existing => existing.Id == report.Id, cancellationToken);
        if (!exists)
        {
            await dbContext.SavedReports.AddAsync(report, cancellationToken);
            await dbContext.SaveChangesAsync(cancellationToken);
        }

        var obsolete = await dbContext.SavedReports
            .OrderByDescending(existing => existing.CreatedAt)
            .Skip(MaxReports)
            .ToListAsync(cancellationToken);
        if (obsolete.Count > 0)
            dbContext.SavedReports.RemoveRange(obsolete);

        if (obsolete.Count > 0)
            await dbContext.SaveChangesAsync(cancellationToken);
        return await GetRecent(cancellationToken);
    }

    public async Task<bool> Delete(string id, CancellationToken cancellationToken = default)
    {
        var report = await dbContext.SavedReports.FindAsync([id], cancellationToken);
        if (report is null)
            return false;

        dbContext.SavedReports.Remove(report);
        await dbContext.SaveChangesAsync(cancellationToken);
        return true;
    }
}
