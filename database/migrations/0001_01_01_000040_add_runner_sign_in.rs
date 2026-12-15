use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("connections", |table| {
            table
                .foreign_uuid("granted_by")
                .nullable()
                .references("users")
                .null_on_delete();
        })
        .await?;
    tx.schema()
        .alter("oauth_codes", |table| {
            table
                .foreign_uuid("granted_by")
                .nullable()
                .references("users")
                .null_on_delete();
        })
        .await?;
    tx.query("INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES ('denrei-runner', 'Denrei Runner', '[\"http://127.0.0.1/callback\"]', now()) ON CONFLICT DO NOTHING")
        .statement()
        .await?;

    Ok(())
}
