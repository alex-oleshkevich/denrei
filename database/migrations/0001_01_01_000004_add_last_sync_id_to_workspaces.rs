use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query("ALTER TABLE workspaces ADD last_sync_id bigint NOT NULL DEFAULT 0")
        .statement()
        .await?;

    Ok(())
}
