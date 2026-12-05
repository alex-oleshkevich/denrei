use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("workspace_invitations", |table| {
            table.uuid("id").primary();
            table.foreign_uuid("workspace_id").constrained().cascade_on_delete();
            table.text("email");
            table.text("role");
            table.text("token_hash").unique();
            table.foreign_uuid("invited_by").references("users");
            table.timestamp("created_at");
            table.timestamp("expires_at");
            table.timestamp("accepted_at").nullable();
            table.timestamp("revoked_at").nullable();
            table.check(
                "workspace_invitations_email_check",
                db::raw!("char_length(email) between 1 and 254"),
            );
            table.check(
                "workspace_invitations_role_check",
                db::raw!("role in ('admin', 'member', 'guest')"),
            );
        })
        .await?;

    tx.query("CREATE UNIQUE INDEX workspace_invitations_pending_email_unique ON workspace_invitations (workspace_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL")
        .statement()
        .await?;

    Ok(())
}
