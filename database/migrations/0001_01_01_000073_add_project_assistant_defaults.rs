use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        "ALTER TABLE ai_providers
             ADD COLUMN can_read_code boolean NOT NULL DEFAULT false,
             ADD COLUMN cached_models jsonb,
             ADD COLUMN models_cached_at timestamptz;
         ALTER TABLE projects
             ADD COLUMN assistant_provider_id uuid,
             ADD COLUMN assistant_model text CHECK (char_length(assistant_model) BETWEEN 1 AND 100),
             ADD COLUMN assistant_effort text CHECK (char_length(assistant_effort) BETWEEN 1 AND 100),
             ADD FOREIGN KEY (workspace_id, assistant_provider_id) REFERENCES ai_providers(workspace_id, id)
                 ON DELETE SET NULL (assistant_provider_id),
             ADD CONSTRAINT projects_assistant_check CHECK (
                 (assistant_provider_id IS NULL AND assistant_model IS NULL AND assistant_effort IS NULL)
                 OR (assistant_provider_id IS NOT NULL AND assistant_model IS NOT NULL)
             );

         CREATE FUNCTION clear_project_assistant_defaults() RETURNS trigger LANGUAGE plpgsql AS $$
         BEGIN
             NEW.assistant_model := NULL;
             NEW.assistant_effort := NULL;
             RETURN NEW;
         END;
         $$;
         CREATE TRIGGER clear_project_assistant_defaults
             BEFORE UPDATE OF assistant_provider_id ON projects
             FOR EACH ROW WHEN (OLD.assistant_provider_id IS NOT NULL AND NEW.assistant_provider_id IS NULL)
             EXECUTE FUNCTION clear_project_assistant_defaults();",
    )
    .unprepared()
    .await?;

    Ok(())
}
