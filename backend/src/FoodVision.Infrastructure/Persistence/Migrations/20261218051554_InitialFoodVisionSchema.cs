using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodVision.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialFoodVisionSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "tables");

            migrationBuilder.CreateTable(
                name: "table_events",
                schema: "tables",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    session_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    table_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    event_type = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    source = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    video_position_seconds = table.Column<double>(type: "double precision", nullable: true),
                    timestamp = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    description = table.Column<string>(type: "text", nullable: false),
                    action_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    clip_url = table.Column<string>(type: "text", nullable: true),
                    version = table.Column<long>(type: "bigint", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_table_events", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "table_session_states",
                schema: "tables",
                columns: table => new
                {
                    session_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    table_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    restaurant_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    has_people = table.Column<bool>(type: "boolean", nullable: false),
                    people_count = table.Column<int>(type: "integer", nullable: false),
                    has_belongings = table.Column<bool>(type: "boolean", nullable: false),
                    is_occupied = table.Column<bool>(type: "boolean", nullable: false),
                    cleaning_status = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    video_freshness = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    last_video_position_seconds = table.Column<double>(type: "double precision", nullable: true),
                    last_video_observation_time = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    was_used_in_session = table.Column<bool>(type: "boolean", nullable: false),
                    version = table.Column<long>(type: "bigint", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    handled_action_ids = table.Column<string>(type: "text", nullable: true, defaultValue: "[]")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_table_session_states", x => new { x.session_id, x.table_id });
                });

            migrationBuilder.CreateTable(
                name: "table_zones",
                schema: "tables",
                columns: table => new
                {
                    id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    restaurant_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    capacity = table.Column<int>(type: "integer", nullable: false),
                    geometry = table.Column<string>(type: "jsonb", nullable: false),
                    zone_type = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false, defaultValue: "table"),
                    role = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    camera_id = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    is_active = table.Column<bool>(type: "boolean", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_table_zones", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_table_events_session_id_table_id_action_id",
                schema: "tables",
                table: "table_events",
                columns: new[] { "session_id", "table_id", "action_id" },
                unique: true,
                filter: "action_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_table_events_session_id_table_id_timestamp",
                schema: "tables",
                table: "table_events",
                columns: new[] { "session_id", "table_id", "timestamp" });

            migrationBuilder.CreateIndex(
                name: "IX_table_events_session_id_table_id_video_position_seconds",
                schema: "tables",
                table: "table_events",
                columns: new[] { "session_id", "table_id", "video_position_seconds" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "table_events",
                schema: "tables");

            migrationBuilder.DropTable(
                name: "table_session_states",
                schema: "tables");

            migrationBuilder.DropTable(
                name: "table_zones",
                schema: "tables");
        }
    }
}
