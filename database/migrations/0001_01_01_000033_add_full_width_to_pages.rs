use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query("ALTER TABLE pages ADD COLUMN full_width boolean NOT NULL DEFAULT false")
        .statement()
        .await?;

    Ok(())
}
