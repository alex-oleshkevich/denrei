use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query("CREATE EXTENSION IF NOT EXISTS pg_trgm").statement().await?;
    tx.query(
        "CREATE INDEX issues_title_trgm_index ON issues USING gin (title gin_trgm_ops) WHERE deleted_at IS NULL",
    )
    .statement()
    .await?;

    Ok(())
}
