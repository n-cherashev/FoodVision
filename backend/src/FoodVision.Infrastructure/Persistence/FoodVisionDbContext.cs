using System.Text.Json;
using FoodVision.Domain.Reports;
using FoodVision.Domain.Tables;
using FoodVision.Domain.Videos;
using Microsoft.EntityFrameworkCore;

namespace FoodVision.Infrastructure.Persistence;

public sealed class FoodVisionDbContext(DbContextOptions<FoodVisionDbContext> options) : DbContext(options)
{
    public const string Schema = "tables";

    public DbSet<TableSessionState> TableSessionStates => Set<TableSessionState>();
    public DbSet<TableEvent> TableEvents => Set<TableEvent>();
    public DbSet<TableZone> TableZones => Set<TableZone>();
    public DbSet<SavedReport> SavedReports => Set<SavedReport>();
    public DbSet<CameraConfiguration> CameraConfigurations => Set<CameraConfiguration>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema(Schema);

        modelBuilder.Entity<TableSessionState>(builder =>
        {
            builder.ToTable("table_session_states");
            builder.HasKey(t => new { t.SessionId, t.TableId });

            builder.Property(t => t.SessionId).HasColumnName("session_id").HasMaxLength(100);
            builder.Property(t => t.TableId).HasColumnName("table_id").HasMaxLength(100);
            builder.Property(t => t.RestaurantId).HasColumnName("restaurant_id").HasMaxLength(100);

            builder.Property(t => t.HasPeople).HasColumnName("has_people");
            builder.Property(t => t.PeopleCount).HasColumnName("people_count");
            builder.Property(t => t.HasBelongings).HasColumnName("has_belongings");
            builder.Property(t => t.IsOccupied).HasColumnName("is_occupied");

            builder.Property(t => t.CleaningStatus).HasColumnName("cleaning_status").HasConversion<string>().HasMaxLength(50);
            builder.Property(t => t.VideoFreshness).HasColumnName("video_freshness").HasConversion<string>().HasMaxLength(50);

            builder.Property(t => t.LastVideoPositionSeconds).HasColumnName("last_video_position_seconds");
            builder.Property(t => t.LastVideoObservationTime).HasColumnName("last_video_observation_time");

            builder.Property(t => t.WasUsedInSession).HasColumnName("was_used_in_session");
            builder.Property(t => t.Version).HasColumnName("version").IsConcurrencyToken();
            builder.Property(t => t.UpdatedAt).HasColumnName("updated_at");

            builder.Property<string>("_handledActionsJson")
                .HasColumnName("handled_action_ids")
                .HasColumnType("text")
                .HasDefaultValue("[]");

            builder.Ignore(t => t.UncommittedEvents);
            builder.Ignore(t => t.HandledActionIds);
        });

        modelBuilder.Entity<TableEvent>(builder =>
        {
            builder.ToTable("table_events");
            builder.HasKey(e => e.Id);

            builder.Property(e => e.Id).HasColumnName("id");
            builder.Property(e => e.SessionId).HasColumnName("session_id").HasMaxLength(100);
            builder.Property(e => e.TableId).HasColumnName("table_id").HasMaxLength(100);
            builder.Property(e => e.EventType).HasColumnName("event_type").HasConversion<string>().HasMaxLength(50);
            builder.Property(e => e.Source).HasColumnName("source").HasConversion<string>().HasMaxLength(50);
            builder.Property(e => e.VideoPositionSeconds).HasColumnName("video_position_seconds");
            builder.Property(e => e.Timestamp).HasColumnName("timestamp");
            builder.Property(e => e.Description).HasColumnName("description");
            builder.Property(e => e.ActionId).HasColumnName("action_id").HasMaxLength(100);
            builder.Property(e => e.ClipUrl).HasColumnName("clip_url");
            builder.Property(e => e.Version).HasColumnName("version");
            builder.Property(e => e.CreatedAt).HasColumnName("created_at");

            builder.HasIndex(e => new { e.SessionId, e.TableId, e.VideoPositionSeconds });
            builder.HasIndex(e => new { e.SessionId, e.TableId, e.Timestamp });
            builder.HasIndex(e => new { e.SessionId, e.TableId, e.ActionId })
                .IsUnique()
                .HasFilter("action_id IS NOT NULL");
        });

        modelBuilder.Entity<TableZone>(builder =>
        {
            builder.ToTable("table_zones");
            builder.HasKey(z => z.Id);

            builder.Property(z => z.Id).HasColumnName("id").HasMaxLength(100);
            builder.Property(z => z.RestaurantId).HasColumnName("restaurant_id").HasMaxLength(100);
            builder.Property(z => z.Name).HasColumnName("name").HasMaxLength(100);
            builder.Property(z => z.Capacity).HasColumnName("capacity");
            builder.Property(z => z.ZoneType).HasColumnName("zone_type").HasMaxLength(50).HasDefaultValue("table");
            builder.Property(z => z.Role).HasColumnName("role").HasMaxLength(100);
            builder.Property(z => z.CameraId).HasColumnName("camera_id").HasMaxLength(100);
            builder.Property(z => z.IsActive).HasColumnName("is_active");
            builder.Property(z => z.CreatedAt).HasColumnName("created_at");
            builder.Property(z => z.UpdatedAt).HasColumnName("updated_at");

            builder.Property(z => z.Geometry)
                .HasColumnName("geometry")
                .HasColumnType("jsonb")
                .HasConversion(
                    g => JsonSerializer.Serialize(g, (JsonSerializerOptions?)null),
                    json => JsonSerializer.Deserialize<TableGeometry>(json, (JsonSerializerOptions?)null)!);
        });

        modelBuilder.Entity<SavedReport>(builder =>
        {
            builder.ToTable("saved_reports");
            builder.HasKey(r => r.Id);

            builder.Property(r => r.Id).HasColumnName("id").HasMaxLength(100);
            builder.Property(r => r.Name).HasColumnName("name").HasMaxLength(300);
            builder.Property(r => r.Venue).HasColumnName("venue").HasMaxLength(200);
            builder.Property(r => r.Period).HasColumnName("period").HasMaxLength(200);
            builder.Property(r => r.Created).HasColumnName("created").HasMaxLength(100);
            builder.Property(r => r.SheetsJson).HasColumnName("sheets").HasColumnType("jsonb");
            builder.Property(r => r.CreatedAt).HasColumnName("created_at");
        });

        modelBuilder.Entity<CameraConfiguration>(builder =>
        {
            builder.ToTable("cameras");
            builder.HasKey(c => c.Id);
            builder.HasIndex(c => new { c.VenueId, c.CameraId }).IsUnique();
            builder.Property(c => c.Id).HasColumnName("id").HasMaxLength(200);
            builder.Property(c => c.VenueId).HasColumnName("venue_id").HasMaxLength(100);
            builder.Property(c => c.CameraId).HasColumnName("camera_id").HasMaxLength(100);
            builder.Property(c => c.Code).HasColumnName("code").HasMaxLength(100);
            builder.Property(c => c.Name).HasColumnName("name").HasMaxLength(200);
            builder.Property(c => c.VenueName).HasColumnName("venue_name").HasMaxLength(200);
            builder.Property(c => c.SourceType).HasColumnName("source_type").HasMaxLength(50);
            builder.Property(c => c.StreamUrl).HasColumnName("stream_url");
            builder.Property(c => c.VideoFilename).HasColumnName("video_filename");
            builder.Property(c => c.IsActive).HasColumnName("is_active");
            builder.Property(c => c.CreatedAt).HasColumnName("created_at");
            builder.Property(c => c.UpdatedAt).HasColumnName("updated_at");
        });
    }
}
