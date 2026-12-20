use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("mcp_servers", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("name");
            table.text("handle");
            table.text("url");
            table.text("auth_kind");
            table.text("credentials").nullable();
            table.timestamp("expires_at").nullable();
            table.boolean("all_projects").default(true);
            table.boolean("all_tools").default(true);
            table.text("status");
            table.text("last_error").nullable();
            table.timestamp("tools_listed_at").nullable();
            table
                .foreign_uuid("connected_by")
                .nullable()
                .references("users")
                .null_on_delete();
            table.foreign_uuid("created_by").references("users");
            table.timestamp("created_at");
            table.timestamp("updated_at");
            table.unique(["workspace_id", "handle"]);
            table.check("mcp_servers_name_check", db::raw!("char_length(name) between 1 and 80"));
            table.check(
                "mcp_servers_handle_check",
                db::raw!("handle ~ '^[a-z][a-z0-9-]{{0,19}}$' and handle <> 'denrei'"),
            );
            table.check(
                "mcp_servers_url_check",
                db::raw!("url like 'https://%' and char_length(url) <= 2048"),
            );
            table.check(
                "mcp_servers_auth_kind_check",
                db::raw!("auth_kind in ('none', 'oauth', 'headers')"),
            );
            table.check(
                "mcp_servers_status_check",
                db::raw!("status in ('not_connected', 'connected', 'reconnect_needed', 'unreachable')"),
            );
            table.check("mcp_servers_last_error_check", db::raw!("char_length(last_error) <= 500"));
        })
        .await?;

    tx.query("CREATE INDEX mcp_servers_expires_at_index ON mcp_servers (expires_at) WHERE expires_at IS NOT NULL")
        .statement()
        .await?;

    tx.schema()
        .create("mcp_server_projects", |table| {
            table
                .foreign_uuid("mcp_server_id")
                .references("mcp_servers")
                .cascade_on_delete();
            table.foreign_uuid("project_id").references("projects").cascade_on_delete();
            table.primary(["mcp_server_id", "project_id"]);
        })
        .await?;

    tx.schema()
        .create("mcp_server_tools", |table| {
            table.uuid("id").primary();
            table
                .foreign_uuid("mcp_server_id")
                .references("mcp_servers")
                .cascade_on_delete();
            table.text("name");
            table.text("description");
            table.boolean("is_read_only");
            table.boolean("is_destructive");
            table.boolean("is_enabled");
            table.unique(["mcp_server_id", "name"]);
            table.check("mcp_server_tools_name_check", db::raw!("char_length(name) <= 128"));
            table.check(
                "mcp_server_tools_description_check",
                db::raw!("char_length(description) <= 2000"),
            );
        })
        .await
}
