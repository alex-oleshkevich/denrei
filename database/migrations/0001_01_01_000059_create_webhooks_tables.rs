use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("webhooks", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("name");
            table.text("url");
            table.text("secret");
            table.jsonb("events");
            table.boolean("all_projects").default(true);
            table.boolean("is_enabled").default(true);
            table.timestamp("failing_since").nullable();
            table.text("disabled_reason").nullable();
            table.foreign_uuid("created_by").references("users");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.index("workspace_id");
            table.check("webhooks_name_check", db::raw!("char_length(name) between 1 and 80"));
            table.check(
                "webhooks_url_check",
                db::raw!("url like 'https://%' and char_length(url) <= 2048"),
            );
            table.check(
                "webhooks_events_check",
                db::raw!("jsonb_typeof(events) = 'array' and jsonb_array_length(events) between 1 and 100"),
            );
            table.check(
                "webhooks_disabled_reason_check",
                db::raw!("char_length(disabled_reason) <= 200"),
            );
        })
        .await?;

    tx.schema()
        .create("webhook_projects", |table| {
            table.foreign_uuid("webhook_id").constrained().cascade_on_delete();
            table.foreign_uuid("project_id").constrained().cascade_on_delete();
            table.primary(["webhook_id", "project_id"]);
        })
        .await?;

    tx.schema()
        .create("webhook_deliveries", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("webhook_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("activity_id")
                .nullable()
                .references("activity")
                .cascade_on_delete();
            table.text("event");
            table.text("body").nullable();
            table.text("state");
            table.integer("attempts").default(0);
            table.small_integer("http_status").nullable();
            table.text("error").nullable();
            table.timestamp("created_at");
            table.timestamp("last_attempt_at").nullable();
            table.unique(["webhook_id", "activity_id"]);
            table.index(["webhook_id", "created_at", "id"]);
            table.index("activity_id");
            table.index("created_at");
            table.check(
                "webhook_deliveries_event_check",
                db::raw!("char_length(event) between 1 and 64"),
            );
            table.check(
                "webhook_deliveries_state_check",
                db::raw!("state in ('queued', 'delivered', 'failed')"),
            );
            table.check(
                "webhook_deliveries_http_status_check",
                db::raw!("http_status between 100 and 599"),
            );
            table.check("webhook_deliveries_error_check", db::raw!("char_length(error) <= 200"));
        })
        .await?;

    tx.query(
        "CREATE INDEX webhook_deliveries_untried_index ON webhook_deliveries (created_at) WHERE state = 'queued' AND attempts = 0",
    )
    .statement()
    .await?;

    Ok(())
}
