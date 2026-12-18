using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace FoodVision.Infrastructure.Persistence;

public sealed class DesignTimeFoodVisionDbContextFactory : IDesignTimeDbContextFactory<FoodVisionDbContext>
{
    public FoodVisionDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__FoodVision")
            ?? Environment.GetEnvironmentVariable("FOODVISION_CONNECTION_STRING")
            ?? "Host=localhost;Database=foodvision;Username=postgres;Password=postgres";
        var options = new DbContextOptionsBuilder<FoodVisionDbContext>()
            .UseNpgsql(connectionString, npgsql => npgsql.MigrationsHistoryTable("__EFMigrationsHistory", FoodVisionDbContext.Schema))
            .Options;
        return new FoodVisionDbContext(options);
    }
}
