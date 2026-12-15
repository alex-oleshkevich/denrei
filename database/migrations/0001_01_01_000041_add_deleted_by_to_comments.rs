use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    for table in ["comments", "epic_comments"] {
        tx.schema()
            .alter(table, |table| {
                table
                    .foreign_uuid("deleted_by")
                    .nullable()
                    .references("users")
                    .null_on_delete();
            })
            .await?;
    }

    Ok(())
}
