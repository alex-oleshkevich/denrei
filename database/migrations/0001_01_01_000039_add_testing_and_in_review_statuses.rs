use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "INSERT INTO statuses (id, project_id, name, category, sort_order, created_at, updated_at)
         SELECT gen_random_uuid(), projects.id, seed.name, 'started', seed.sort_order, now(), now()
         FROM projects
         CROSS JOIN (VALUES
             ('Testing', 2),
             ('In Review', 3)
         ) AS seed (name, sort_order)
         ON CONFLICT (project_id, name) DO NOTHING",
    )
    .statement()
    .await?;

    Ok(())
}
