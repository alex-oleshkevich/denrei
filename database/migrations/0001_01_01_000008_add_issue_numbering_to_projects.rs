use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("projects", |table| {
            table.integer("next_issue_number").default(1);
            table.check("projects_next_issue_number_check", db::raw!("next_issue_number > 0"));
            table.unique(["workspace_id", "id"]);
        })
        .await?;

    Ok(())
}
