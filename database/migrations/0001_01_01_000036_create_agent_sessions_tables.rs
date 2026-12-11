use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("agent_sessions", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("agent_id").references("users").cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table
                .foreign_uuid("issue_id")
                .nullable()
                .references("issues")
                .null_on_delete();
            table.foreign_uuid("started_by_id").references("users");
            table.text("title");
            table.text("status");
            table.text("error_reason").nullable();
            table.text("model").nullable();
            table.text("effort").nullable();
            table.big_integer("context_used_tokens").nullable();
            table.big_integer("context_window_tokens").nullable();
            table.big_integer("input_tokens").nullable();
            table.big_integer("output_tokens").nullable();
            table.big_integer("cache_read_tokens").nullable();
            table.big_integer("active_ms").default(0);
            table.big_integer("cost_micro_usd").nullable();
            table.timestamp("last_activity_at");
            table.timestamp("started_at");
            table.timestamp("closed_at").nullable();
            table.index(["workspace_id", "last_activity_at"]);
            table.check("agent_sessions_title_check", db::raw!("char_length(title) between 1 and 256"));
            table.check(
                "agent_sessions_status_check",
                db::raw!("status in ('idle', 'running', 'asking', 'error', 'closed')"),
            );
            table.check(
                "agent_sessions_error_reason_check",
                db::raw!("error_reason in ('turn_failed', 'agent_crashed', 'usage_limit', 'context_full')"),
            );
            table.check("agent_sessions_model_check", db::raw!("char_length(model) between 1 and 100"));
            table.check("agent_sessions_effort_check", db::raw!("char_length(effort) between 1 and 100"));
            table.check(
                "agent_sessions_closed_check",
                db::raw!("(status = 'closed') = (closed_at is not null)"),
            );
        })
        .await?;

    tx.schema()
        .create("session_entries", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("session_id")
                .references("agent_sessions")
                .cascade_on_delete();
            table.text("kind");
            table.foreign_uuid("author_id").nullable().references("users");
            table.text("acp_id").nullable();
            table.jsonb("body");
            table.boolean("is_queued").default(false);
            table.timestamps();
            table.unique(["session_id", "acp_id"]);
            table.index(["session_id", "id"]);
            table.check(
                "session_entries_kind_check",
                db::raw!("kind in ('prompt', 'reply', 'thought', 'tool', 'approval', 'error', 'options', 'stop')"),
            );
            table.check("session_entries_acp_id_check", db::raw!("char_length(acp_id) <= 200"));
            table.check("session_entries_body_check", db::raw!("pg_column_size(body) <= 1100000"));
        })
        .await?;

    tx.schema()
        .alter("files", |table| {
            table
                .foreign_uuid("session_entry_id")
                .nullable()
                .references("session_entries")
                .null_on_delete();
        })
        .await?;

    tx.query("CREATE INDEX agent_sessions_last_activity_at_index ON agent_sessions (last_activity_at) WHERE closed_at IS NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX agent_sessions_agent_id_index ON agent_sessions (agent_id) WHERE closed_at IS NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX agent_sessions_issue_id_index ON agent_sessions (issue_id) WHERE issue_id IS NOT NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX session_entries_session_id_index ON session_entries (session_id) WHERE is_queued")
        .statement()
        .await?;
    tx.query("CREATE INDEX files_session_entry_id_index ON files (session_entry_id) WHERE session_entry_id IS NOT NULL")
        .statement()
        .await?;

    Ok(())
}
