namespace FoodVision.Domain.Reports;

public sealed class SavedReport
{
    public string Id { get; private set; } = null!;
    public string Name { get; private set; } = null!;
    public string Venue { get; private set; } = null!;
    public string Period { get; private set; } = null!;
    public string Created { get; private set; } = null!;
    public string SheetsJson { get; private set; } = "[]";
    public DateTimeOffset CreatedAt { get; private set; }

    private SavedReport() { }

    public SavedReport(string id, string name, string venue, string period, string created, string sheetsJson)
    {
        Id = id;
        Name = name;
        Venue = venue;
        Period = period;
        Created = created;
        SheetsJson = sheetsJson;
        CreatedAt = DateTimeOffset.UtcNow;
    }
}
