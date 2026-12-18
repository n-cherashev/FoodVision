using FoodVision.Application.Abstractions.Analytics;
using FoodVision.Infrastructure.Analytics;
using FoodVision.Application.Features.Tables.Abstractions;
using FoodVision.Application.Features.Reports.Abstractions;
using FoodVision.Application.Features.Videos.Abstractions;
using FoodVision.Infrastructure.Persistence;
using FoodVision.Infrastructure.Persistence.Repositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodVision.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddFoodVisionInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<AnalyticsOptions>()
            .BindConfiguration(AnalyticsOptions.SectionName)
            .Validate(options => Uri.TryCreate(options.BaseUrl, UriKind.Absolute, out _), "Analytics:BaseUrl must be an absolute URI.")
            .ValidateOnStart();
        services.AddHttpClient<AnalyticsClient>((serviceProvider, client) =>
        {
            var options = serviceProvider.GetRequiredService<Microsoft.Extensions.Options.IOptions<AnalyticsOptions>>().Value;
            client.BaseAddress = new Uri(options.BaseUrl);
            client.Timeout = Timeout.InfiniteTimeSpan;
        });
        services.AddScoped<IAnalyticsClient>(serviceProvider => serviceProvider.GetRequiredService<AnalyticsClient>());
        var connectionString = configuration.GetConnectionString("FoodVision");
        if (!string.IsNullOrWhiteSpace(connectionString))
        {
            services.AddDbContextPool<FoodVisionDbContext>(options => options.UseNpgsql(
                connectionString,
                npgsql => npgsql.MigrationsHistoryTable("__EFMigrationsHistory", FoodVisionDbContext.Schema)));
            services.AddScoped<ITableSessionRepository, TableSessionRepository>();
            services.AddScoped<ITableZoneRepository, TableZoneRepository>();
            services.AddScoped<ISavedReportRepository, SavedReportRepository>();
            services.AddScoped<ICameraRepository, CameraRepository>();
        }
        return services;
    }
}
