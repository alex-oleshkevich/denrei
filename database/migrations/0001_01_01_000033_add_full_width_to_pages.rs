use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query("ALTER TABLE pages ADD COLUMN full_width boolean NOT NULL DEFAULT false")
        .statement()
        .await?;

    Ok(())
}
