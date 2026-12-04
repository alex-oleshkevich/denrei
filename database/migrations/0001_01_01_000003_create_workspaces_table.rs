use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("workspaces", |table| {
            table.uuid("id").primary();
            table.text("name");
            table.text("slug").unique();
            table.timestamps();
            table.check("workspaces_name_check", db::raw!("char_length(name) between 1 and 64"));
            // 3..48 characters, no leading or trailing hyphen...
            table.check(
                "workspaces_slug_check",
                db::raw!("char_length(slug) between 3 and 48 and slug ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'"),
            );
        })
        .await?;

    tx.schema()
        .create("workspace_members", |table| {
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.foreign_uuid("user_id").constrained().cascade_on_delete();
            table.text("role");
            table.timestamp("created_at");
            table.timestamp("removed_at").nullable();
            table.primary(["workspace_id", "user_id"]);
            table.check(
                "workspace_members_role_check",
                db::raw!("role in ('owner', 'admin', 'member', 'guest')"),
            );
        })
        .await?;

    // Lists a user's active workspaces without scanning removed memberships...
    tx.query("CREATE INDEX workspace_members_active_user_id_index ON workspace_members (user_id) WHERE removed_at IS NULL")
        .statement()
        .await?;

    Ok(())
}
