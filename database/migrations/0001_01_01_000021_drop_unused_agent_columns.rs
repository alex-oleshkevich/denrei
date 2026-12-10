use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("connections", |table| {
            table.drop_column("granted_by");
        })
        .await?;
    tx.schema()
        .alter("oauth_codes", |table| {
            table.drop_column("granted_by");
        })
        .await?;
    tx.schema()
        .alter("users", |table| {
            table.drop_column(["description", "created_by"]);
        })
        .await?;

    Ok(())
}
