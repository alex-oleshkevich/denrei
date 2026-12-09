use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema().rename("facts", "agent_memories").await?;

    tx.query(
        "DO $$ \
         DECLARE old_name text; \
         BEGIN \
           FOR old_name IN \
             SELECT conname FROM pg_constraint WHERE conrelid = 'agent_memories'::regclass AND conname LIKE 'facts\\_%' \
           LOOP \
             EXECUTE format( \
               'ALTER TABLE agent_memories RENAME CONSTRAINT %I TO %I', \
               old_name, 'agent_memories_' || substr(old_name, 7)); \
           END LOOP; \
         END $$",
    )
    .statement()
    .await?;

    tx.query("ALTER INDEX facts_project_id_created_at_index RENAME TO agent_memories_project_id_created_at_index")
        .statement()
        .await?;

    Ok(())
}
