use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "DELETE FROM runners r USING runners newer \
         WHERE newer.workspace_id = r.workspace_id AND newer.user_id = r.user_id \
         AND (newer.status_changed_at, newer.id) > (r.status_changed_at, r.id)",
    )
    .statement()
    .await?;

    tx.schema()
        .alter("runners", |table| {
            table.drop_unique(["workspace_id", "user_id", "name"]);
            table.unique(["workspace_id", "user_id"]);
            table.jsonb("quotas").nullable();
            table.timestamp("quotas_reported_at").nullable();
            table.check("runners_quotas_check", db::raw!("pg_column_size(quotas) <= 8192"));
        })
        .await?;

    tx.schema()
        .alter("workspaces", |table| {
            table.small_integer("session_close_days").default(3);
            table.check(
                "workspaces_session_close_days_check",
                db::raw!("session_close_days between 1 and 90"),
            );
        })
        .await
}
