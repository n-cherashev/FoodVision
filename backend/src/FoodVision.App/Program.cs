using FoodVision.Api.Services;
using FoodVision.Tables.Infrastructure.Postgres;
using FoodVision.Tables.Application;
using FoodVision.Orders.Infrastructure.Postgres;
using FoodVision.Orders.Application;
using FoodVision.Shared.Framework.Database;
using FoodVision.Shared.Core.Abstractions;

var builder = WebApplication.CreateBuilder(args);
if (!string.IsNullOrWhiteSpace(builder.Configuration.GetConnectionString("FoodVision")))
{
    builder.Services.AddTablesPostgres(builder.Configuration);
    builder.Services.AddOrdersPostgres(builder.Configuration);
}
builder.Services.AddTablesApplication();
builder.Services.AddOrdersApplication();
builder.Services.AddHandlers(typeof(FoodVision.Tables.Application.Features.GetTableZonesHandler).Assembly);
builder.Services.AddHandlers(typeof(FoodVision.Orders.Application.Features.OpenOrderHandler).Assembly);
builder.Services.AddSingleton<PlatformStateStore>();
builder.Services.AddSingleton<StaticDemoRepository>();
builder.Services.AddSingleton<RealtimeEventsHub>();
builder.Services.AddHttpClient("notifications");
builder.Services.AddHttpClient("ollama", client =>
{
    client.Timeout = TimeSpan.FromSeconds(90);
});
builder.Services.AddSingleton<NotificationService>();
builder.Services.AddSingleton<AssistantService>();
builder.Services.AddHttpClient<AnalyticsClient>(client =>
{
    var baseUrl = builder.Configuration["Analytics:BaseUrl"] ?? "http://localhost:5000";
    client.BaseAddress = new Uri(baseUrl);
    client.Timeout = Timeout.InfiniteTimeSpan;
});
builder.Services.AddControllers();
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173", "http://localhost:8081"])
    .AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
using (var scope = app.Services.CreateScope())
{
    foreach (var migrator in scope.ServiceProvider.GetServices<IModuleDatabaseMigrator>())
        await migrator.MigrateAsync();
    await scope.ServiceProvider.GetRequiredService<PlatformStateStore>().EnsureInitializedAsync();
    await scope.ServiceProvider.GetRequiredService<StaticDemoRepository>().SeedDatabaseFromStaticIfNeededAsync();
}
app.UseWebSockets();
app.UseCors();
app.Map("/api/ws/events", async (HttpContext ctx, RealtimeEventsHub hub) =>
{
    await hub.HandleWebSocketAsync(ctx);
});
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "ready" }));
app.Run();
