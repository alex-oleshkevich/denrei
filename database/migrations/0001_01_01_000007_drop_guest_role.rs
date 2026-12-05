use laravel::db::{self, AnyTransaction};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.query("UPDATE workspace_members SET role = 'member', removed_at = coalesce(removed_at, now()) WHERE role = 'guest'")
        .statement()
        .await?;
    tx.query("UPDATE workspace_invitations SET role = 'member', revoked_at = coalesce(revoked_at, CASE WHEN accepted_at IS NULL THEN now() END) WHERE role = 'guest'")
        .statement()
        .await?;

    tx.schema()
        .alter("workspace_members", |table| {
            table.drop_check("workspace_members_role_check");
            table.check("workspace_members_role_check", db::raw!("role in ('owner', 'admin', 'member')"));
        })
        .await?;
    tx.schema()
        .alter("workspace_invitations", |table| {
            table.drop_check("workspace_invitations_role_check");
            table.check("workspace_invitations_role_check", db::raw!("role in ('admin', 'member')"));
        })
        .await?;

    Ok(())
}
