use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query("CREATE INDEX session_entries_stops_index ON session_entries (session_id) WHERE kind = 'stop'")
        .statement()
        .await?;

    Ok(())
}
