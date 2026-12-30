use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("ai_providers", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("name");
            table.text("kind");
            table.text("base_url").nullable();
            table.text("encrypted_api_key");
            table.timestamps();
            table.unique(["workspace_id", "name"]);
            table.unique(["workspace_id", "id"]);
            table.check("ai_providers_name_check", db::raw!("char_length(name) between 1 and 64"));
            table.check("ai_providers_kind_check", db::raw!("(kind IN ('openai','anthropic','openrouter') AND base_url IS NULL) OR (kind IN ('openai_compatible','anthropic_compatible') AND base_url IS NOT NULL AND char_length(base_url) between 1 and 2048)"));
        })
        .await?;

    tx.schema()
        .create("agent_settings", |table| {
            table.uuid("workspace_id");
            table.uuid("agent_id");
            table.uuid("provider_id").nullable();
            table.text("model").nullable();
            table.text("effort").nullable();
            table.boolean("can_read_code").default(false);
            table.primary(["workspace_id", "agent_id"]);
            table.foreign(["workspace_id", "agent_id"]).references("workspace_members", ["workspace_id", "user_id"]).cascade_on_delete();
            table.foreign(["workspace_id", "provider_id"]).references("ai_providers", ["workspace_id", "id"]).restrict_on_delete();
            table.index(["workspace_id", "provider_id"]);
            table.check("agent_settings_model_check", db::raw!("char_length(model) between 1 and 100"));
            table.check("agent_settings_effort_check", db::raw!("char_length(effort) between 1 and 100"));
            table.check("agent_settings_type_check", db::raw!("(provider_id IS NULL AND NOT can_read_code) OR (provider_id IS NOT NULL AND model IS NOT NULL)"));
        })
        .await?;

    tx.query("ALTER TABLE agent_sessions ADD COLUMN provider_id uuid, ADD FOREIGN KEY (workspace_id, provider_id) REFERENCES ai_providers(workspace_id, id) ON DELETE RESTRICT").statement().await?;
    tx.query("CREATE INDEX agent_sessions_provider_index ON agent_sessions(workspace_id, provider_id)").statement().await?;
    Ok(())
}
