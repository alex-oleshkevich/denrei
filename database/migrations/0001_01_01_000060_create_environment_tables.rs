use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("environments", |table| {
            table.uuid("id").primary();
            table.uuid("workspace_id");
            table.uuid("project_id");
            table.text("name");
            table.text("url").nullable();
            table.text("pull_request_url").nullable();
            table.timestamps();
            table
                .foreign(["workspace_id", "project_id"])
                .references("projects", ["workspace_id", "id"])
                .cascade_on_delete();
            table.check("environments_name_check", db::raw!("char_length(name) between 1 and 60"));
            table.check("environments_url_check", db::raw!("char_length(url) <= 2048"));
            table.check(
                "environments_pull_request_url_check",
                db::raw!("char_length(pull_request_url) <= 2048"),
            );
        })
        .await?;

    tx.schema()
        .create("deployments", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("environment_id").constrained().cascade_on_delete();
            table.text("status");
            table.text("ref").nullable();
            table.text("sha").nullable();
            table.text("error").nullable();
            table.text("log_url").nullable();
            table.foreign_uuid("actor_id").nullable().references("users").null_on_delete();
            table.timestamp("created_at");
            table.timestamp("started_at").nullable();
            table.timestamp("finished_at").nullable();
            table.check(
                "deployments_status_check",
                db::raw!("status in ('requested', 'running', 'succeeded', 'failed', 'canceled')"),
            );
            table.check("deployments_ref_check", db::raw!("char_length(ref) <= 255"));
            table.check("deployments_sha_check", db::raw!("char_length(sha) between 7 and 64"));
            table.check("deployments_error_check", db::raw!("char_length(error) <= 4000"));
            table.check("deployments_log_url_check", db::raw!("char_length(log_url) <= 2048"));
        })
        .await?;

    tx.schema()
        .create("environment_issues", |table| {
            table.foreign_uuid("environment_id").constrained().cascade_on_delete();
            table.foreign_uuid("issue_id").constrained().cascade_on_delete();
            table.foreign_uuid("deployment_id").constrained().cascade_on_delete();
            table.primary(["environment_id", "issue_id"]);
            table.index(["issue_id"]);
            table.index(["deployment_id"]);
        })
        .await?;

    // The schema builder has no timestamptz, and the replies read these from JSON, which needs the offset.
    tx.query(
        "ALTER TABLE environments ALTER created_at TYPE timestamptz, ALTER updated_at TYPE timestamptz;
         ALTER TABLE deployments ALTER created_at TYPE timestamptz, ALTER started_at TYPE timestamptz,
             ALTER finished_at TYPE timestamptz;
         CREATE UNIQUE INDEX environments_project_name_unique ON environments (project_id, lower(name));
         CREATE INDEX deployments_environment_created_index ON deployments (environment_id, created_at DESC);
         CREATE UNIQUE INDEX deployments_active_unique ON deployments (environment_id)
             WHERE status IN ('requested', 'running');",
    )
    .unprepared()
    .await?;

    Ok(())
}
