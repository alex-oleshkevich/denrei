use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for table in ["epics", "comments", "epic_comments", "labels"] {
        tx.schema()
            .alter(table, |table| {
                table.timestamp("deleted_at").nullable();
                table.index(["deleted_at"]);
            })
            .await?;
    }

    tx.schema()
        .alter("issues", |table| {
            table.index(["deleted_at"]);
        })
        .await
}
