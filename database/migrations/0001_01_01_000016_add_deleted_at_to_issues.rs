use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("issues", |table| {
            table.timestamp("deleted_at").nullable();
        })
        .await?;

    tx.query("CREATE INDEX issues_project_id_live_index ON issues (project_id) WHERE deleted_at IS NULL")
        .statement()
        .await?;

    Ok(())
}
