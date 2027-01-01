use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("search_providers", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("kind");
            table.text("encrypted_api_key");
            table.text("model").nullable();
            table.big_integer("price_micro_usd").nullable();
            table.text("status");
            table.boolean("is_default");
            table.timestamps();
            table.unique(["workspace_id", "kind"]);
            table.check(
                "search_providers_kind_check",
                db::raw!("kind in ('exa', 'brave', 'tavily', 'openrouter')"),
            );
            table.check(
                "search_providers_model_check",
                db::raw!("model is null or (kind = 'openrouter' and char_length(model) between 1 and 100)"),
            );
            table.check(
                "search_providers_price_check",
                db::raw!("price_micro_usd is null or (kind in ('brave', 'tavily') and price_micro_usd >= 0)"),
            );
            table.check(
                "search_providers_status_check",
                db::raw!("status in ('connected', 'key_rejected', 'out_of_credit')"),
            );
        })
        .await?;

    tx.schema()
        .create("web_searches", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("agent_id").references("users");
            table
                .foreign_uuid("session_id")
                .nullable()
                .references("agent_sessions")
                .null_on_delete();
            table.text("provider_kind");
            table.big_integer("cost_micro_usd").nullable();
            table.timestamp("created_at");
            table.index(["workspace_id", "created_at"]);
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX search_providers_workspace_id_default_unique ON search_providers (workspace_id) WHERE is_default")
        .statement()
        .await?;
    tx.query("CREATE INDEX web_searches_session_id_index ON web_searches (session_id) WHERE session_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
