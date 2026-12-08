use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("runners", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("user_id");
            table.text("name");
            table.jsonb("labels").default(db::raw!("'{{}}'::jsonb"));
            table.jsonb("agent_info").nullable();
            table.text("status");
            table.text("status_reason").nullable();
            table.timestamp("status_changed_at");
            table.unique(["workspace_id", "user_id", "name"]);
            table
                .foreign(["workspace_id", "user_id"])
                .references("workspace_members", ["workspace_id", "user_id"])
                .cascade_on_delete();
            table.check("runners_name_check", db::raw!("char_length(name) between 1 and 64"));
            table.check("runners_labels_check", db::raw!("jsonb_typeof(labels) = 'object'"));
            table.check(
                "runners_agent_info_check",
                db::raw!("agent_info is null or jsonb_typeof(agent_info) = 'object'"),
            );
            table.check("runners_status_check", db::raw!("status in ('online', 'disconnected')"));
            table.check(
                "runners_status_reason_check",
                db::raw!("char_length(status_reason) <= 123"),
            );
            table.check(
                "runners_status_reason_disconnected_check",
                db::raw!("status = 'disconnected' or status_reason is null"),
            );
        })
        .await
}
