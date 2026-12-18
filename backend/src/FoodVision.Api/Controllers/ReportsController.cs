using FoodVision.Application.Features.Reports.Commands.DeleteSavedReport;
using FoodVision.Application.Features.Reports.Commands.SaveSavedReport;
using FoodVision.Application.Features.Reports.Models;
using FoodVision.Application.Features.Reports.Queries.GetSavedReports;
using FoodVision.Shared.Core.Abstractions;
using Microsoft.AspNetCore.Mvc;

namespace FoodVision.Api.Controllers;

[ApiController]
[Route("api/platform/reports")]
public sealed class ReportsController(IDispatcher dispatcher) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<IReadOnlyList<SavedReportDto>, GetSavedReportsQuery>(new(), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpPost]
    public async Task<IActionResult> Save([FromBody] SavedReportDto report, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<IReadOnlyList<SavedReportDto>, SaveSavedReportCommand>(new(report), cancellationToken);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(new { error = result.Error });
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string id, CancellationToken cancellationToken)
    {
        var result = await dispatcher.Send<bool, DeleteSavedReportCommand>(new(id), cancellationToken);
        if (result.IsFailure) return BadRequest(new { error = result.Error });
        return result.Value ? NoContent() : NotFound(new { error = $"Report '{id}' was not found." });
    }
}
