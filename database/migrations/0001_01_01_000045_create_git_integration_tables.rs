use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("code_hosts", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("kind");
            table.text("state");
            table.text("account_id");
            table.text("account_name");
            table.text("installation_id").unique();
            table.timestamps();
            table.unique(["kind", "account_id"]);
            table.check("code_hosts_kind_check", db::raw!("kind IN ('github')"));
            table.check(
                "code_hosts_state_check",
                db::raw!("state IN ('active', 'suspended', 'disconnected')"),
            );
        })
        .await?;

    tx.schema()
        .create("repositories", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("code_host_id").constrained().cascade_on_delete();
            table.big_integer("host_repository_id");
            table.text("path");
            table.timestamps();
            table.unique(["code_host_id", "host_repository_id"]);
            table.check(
                "repositories_path_check",
                db::raw!("char_length(path) <= 255 AND path ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'"),
            );
        })
        .await?;

    tx.schema()
        .create("pull_requests", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("repository_id").constrained().cascade_on_delete();
            table.integer("number");
            table.text("title");
            table.text("state");
            table.text("checks").nullable();
            table.text("head_sha");
            table.timestamps();
            table.unique(["repository_id", "number"]);
            table.index(["repository_id", "head_sha"]);
            table.check(
                "pull_requests_title_check",
                db::raw!("char_length(title) BETWEEN 1 AND 1000"),
            );
            table.check(
                "pull_requests_state_check",
                db::raw!("state IN ('draft', 'open', 'merged', 'closed')"),
            );
            table.check(
                "pull_requests_checks_check",
                db::raw!("checks IN ('passing', 'failing', 'running')"),
            );
        })
        .await?;

    tx.schema()
        .create("pull_request_issues", |table| {
            table.foreign_uuid("pull_request_id").constrained().cascade_on_delete();
            table.foreign_uuid("issue_id").constrained().cascade_on_delete();
            table.primary(["pull_request_id", "issue_id"]);
            table.index(["issue_id"]);
        })
        .await
}
