using CSharpFunctionalExtensions;
using FoodVision.Application.Features.Reports.Abstractions;
using FoodVision.Shared.Core.Abstractions;

namespace FoodVision.Application.Features.Reports.Commands.DeleteSavedReport;

public sealed record DeleteSavedReportCommand(string Id) : ICommand;

public sealed class DeleteSavedReportHandler(ISavedReportRepository repository)
    : ICommandHandler<bool, DeleteSavedReportCommand>
{
    public async Task<Result<bool, string>> Handle(DeleteSavedReportCommand command, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(command.Id))
            return Result.Failure<bool, string>("Report id is required.");
        return Result.Success<bool, string>(await repository.Delete(command.Id.Trim(), cancellationToken));
    }
}
