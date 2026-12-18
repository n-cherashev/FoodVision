using FoodVision.Application;
using FoodVision.Infrastructure;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddFoodVisionApplication();
builder.Services.AddFoodVisionInfrastructure(builder.Configuration);
builder.Services.AddControllers();

var app = builder.Build();
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "ready" }));
app.Run();
