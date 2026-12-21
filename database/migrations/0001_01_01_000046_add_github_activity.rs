use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "ALTER TABLE users DROP CONSTRAINT users_kind_check,
         ADD CONSTRAINT users_kind_check CHECK (kind IN ('human', 'agent', 'service'))",
    )
    .statement()
    .await?;

    tx.query(
        "INSERT INTO users (id, name, email, kind, created_at, updated_at)
         VALUES (gen_random_uuid(), 'GitHub', 'github@service.invalid', 'service', now(), now())",
    )
    .statement()
    .await?;

    tx.query("CREATE UNIQUE INDEX activity_issue_event_key_unique ON activity (issue_id, (data->>'event_key')) WHERE data ? 'event_key'")
        .statement()
        .await?;

    Ok(())
}
