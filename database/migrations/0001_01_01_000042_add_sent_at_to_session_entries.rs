use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("session_entries", |table| {
            table.timestamp("sent_at").nullable();
        })
        .await?;
    tx.query("UPDATE session_entries SET sent_at = created_at WHERE NOT is_queued")
        .statement()
        .await?;
    tx.query("DROP INDEX session_entries_session_id_index").statement().await?;
    tx.schema()
        .alter("session_entries", |table| {
            table.drop_column("is_queued");
            table.drop_index(["session_id", "id"]);
            table.index(["session_id", "sent_at", "id"]);
        })
        .await?;
    tx.query("CREATE INDEX session_entries_queued_prompts_index ON session_entries (session_id) WHERE kind = 'prompt' AND sent_at IS NULL")
        .statement()
        .await?;

    Ok(())
}
