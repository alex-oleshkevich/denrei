use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("session_entries", |table| {
            table.drop_check("session_entries_kind_check");
            table.check(
                "session_entries_kind_check",
                db::raw!("kind in ('prompt', 'reply', 'thought', 'tool', 'question', 'error', 'options', 'stop')"),
            );
        })
        .await
}
