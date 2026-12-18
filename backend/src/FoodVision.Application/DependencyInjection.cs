using FoodVision.Shared.Core.Abstractions;
using Microsoft.Extensions.DependencyInjection;

namespace FoodVision.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddFoodVisionApplication(this IServiceCollection services)
    {
        services.AddHandlers(typeof(DependencyInjection).Assembly);
        return services;
    }
}
