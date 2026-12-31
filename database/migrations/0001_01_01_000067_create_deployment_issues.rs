use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("deployment_issues", |table| {
            table.foreign_uuid("deployment_id").constrained().cascade_on_delete();
            table.foreign_uuid("issue_id").constrained().cascade_on_delete();
            table.primary(["deployment_id", "issue_id"]);
            table.index(["issue_id"]);
        })
        .await?;

    tx.query("INSERT INTO deployment_issues (deployment_id, issue_id) SELECT deployment_id, issue_id FROM environment_issues")
        .statement()
        .await?;

    Ok(())
}
