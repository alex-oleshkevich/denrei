use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("oauth_clients", |table| {
            table.text("id").primary();
            table.text("name");
            table.jsonb("redirect_uris");
            table.timestamp("created_at");
            table.check(
                "oauth_clients_redirect_uris_check",
                db::raw!("jsonb_typeof(redirect_uris) = 'array' and jsonb_array_length(redirect_uris) <= 5"),
            );
            table.check("oauth_clients_name_check", db::raw!("char_length(name) between 1 and 100"));
        })
        .await?;

    tx.schema()
        .create("connections", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("user_id").references("users").cascade_on_delete();
            table.foreign_uuid("granted_by").references("users").cascade_on_delete();
            table.text("client_id").nullable();
            table.text("name").nullable();
            table.text("scope");
            table.binary("secret_hash");
            table.binary("previous_secret_hash").nullable();
            table.timestamp("rotated_at").nullable();
            table.binary("access_token_hash").nullable();
            table.timestamp("access_expires_at").nullable();
            table.timestamp("expires_at").nullable();
            table.timestamp("last_used_at").nullable();
            table.timestamp("created_at");
            table.timestamp("revoked_at").nullable();
            table
                .foreign(["client_id"])
                .references("oauth_clients", ["id"])
                .cascade_on_delete();
            table.check("connections_name_check", db::raw!("char_length(name) <= 100"));
            table.check("connections_scope_check", db::raw!("scope in ('read', 'write')"));
        })
        .await?;

    tx.query("CREATE INDEX connections_workspace_id_user_id_index ON connections (workspace_id, user_id) WHERE revoked_at IS NULL")
        .statement()
        .await?;
    tx.query("CREATE INDEX connections_granted_by_index ON connections (granted_by) WHERE revoked_at IS NULL")
        .statement()
        .await?;

    tx.schema()
        .create("oauth_codes", |table| {
            table.uuid("id").primary();
            table.text("kind");
            table.binary("code_hash").unique();
            table.text("user_code").nullable().unique();
            table.text("client_id");
            table.text("redirect_uri").nullable();
            table.text("code_challenge").nullable();
            table.text("scope").nullable();
            table
                .foreign_uuid("workspace_id")
                .nullable()
                .references("workspaces")
                .cascade_on_delete();
            table
                .foreign_uuid("user_id")
                .nullable()
                .references("users")
                .cascade_on_delete();
            table
                .foreign_uuid("granted_by")
                .nullable()
                .references("users")
                .cascade_on_delete();
            table.text("status").default("pending");
            table.integer("interval_seconds").default(5);
            table.timestamp("last_polled_at").nullable();
            table.timestamp("expires_at");
            table.timestamp("consumed_at").nullable();
            table
                .foreign_uuid("connection_id")
                .nullable()
                .references("connections")
                .cascade_on_delete();
            table.timestamp("created_at");
            table
                .foreign(["client_id"])
                .references("oauth_clients", ["id"])
                .cascade_on_delete();
            table.check("oauth_codes_kind_check", db::raw!("kind in ('authorization', 'device')"));
            table.check("oauth_codes_scope_check", db::raw!("scope in ('read', 'write')"));
            table.check(
                "oauth_codes_status_check",
                db::raw!("status in ('pending', 'approved', 'denied')"),
            );
        })
        .await?;

    Ok(())
}
