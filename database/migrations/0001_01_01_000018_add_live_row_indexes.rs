use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query("CREATE INDEX issues_workspace_id_live_index ON issues (workspace_id) WHERE deleted_at IS NULL")
        .statement()
        .await?;
    tx.query(
        "CREATE INDEX files_unclaimed_created_at_index ON files (created_at) WHERE issue_id IS NULL AND comment_id IS NULL AND deleted_at IS NULL",
    )
    .statement()
    .await?;

    Ok(())
}
