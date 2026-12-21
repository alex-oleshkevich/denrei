use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("workspaces", |table| {
            table.text("timezone").default("UTC");
            table.check(
                "workspaces_timezone_check",
                db::raw!("char_length(timezone) between 1 and 64"),
            );
        })
        .await?;

    tx.schema()
        .create("loops", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table
                .foreign_uuid("project_id")
                .nullable()
                .references("projects")
                .cascade_on_delete();
            table
                .foreign_uuid("agent_id")
                .nullable()
                .references("users")
                .cascade_on_delete();
            table.foreign_uuid("owner_id").references("users");
            table.text("title");
            table.text("description").nullable();
            table.text("instructions").default("");
            table.text("recurrence");
            table.date("starts_on");
            table.boolean("enabled").default(false);
            table.timestamp("next_run_at").nullable();
            table.timestamps();
            table.index(["workspace_id", "title"]);
            table.check("loops_title_check", db::raw!("char_length(title) between 1 and 256"));
            table.check(
                "loops_description_check",
                db::raw!("char_length(description) between 1 and 2000"),
            );
            table.check(
                "loops_instructions_check",
                db::raw!("char_length(instructions) <= 100000"),
            );
            table.check(
                "loops_recurrence_check",
                db::raw!("char_length(recurrence) between 1 and 500"),
            );
            table.check(
                "loops_enabled_check",
                db::raw!(
                    "NOT enabled OR (agent_id IS NOT NULL AND char_length(instructions) > 0 AND next_run_at IS NOT NULL)"
                ),
            );
            table.check("loops_next_run_check", db::raw!("enabled OR next_run_at IS NULL"));
        })
        .await?;

    tx.query("CREATE INDEX loops_next_run_at_enabled_index ON loops (next_run_at) WHERE enabled")
        .statement()
        .await?;

    tx.schema()
        .alter("agent_sessions", |table| {
            table.foreign_uuid("loop_id").nullable().references("loops").null_on_delete();
            table.index(["loop_id", "started_at"]);
        })
        .await
}
