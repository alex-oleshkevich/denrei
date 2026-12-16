use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("session_entries", |table| {
            table.integer("queue_position").default(0);
            table.text("steer").nullable();
            table.timestamp("dispatched_at").nullable();
            table.check("session_entries_steer_check", db::raw!("steer in ('requested', 'refused')"));
        })
        .await
}
