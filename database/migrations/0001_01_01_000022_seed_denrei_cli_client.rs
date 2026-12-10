use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query("INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES ('denrei-cli', 'Denrei CLI', '[]', now()) ON CONFLICT DO NOTHING")
        .statement()
        .await?;

    Ok(())
}
