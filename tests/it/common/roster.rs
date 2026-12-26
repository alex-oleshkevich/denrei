use app::actions::workspaces::create_with_owner;
use app::models::{Activity, User, UserKind, Workspace, WorkspaceInvitation, WorkspaceMember};
use laravel::db;
use laravel::model::create;
use laravel::testing::prelude::*;

pub async fn a_user(email: &str) -> User {
    create!(User { name: "Ada", email }).await.expect("a valid user")
}

pub async fn a_workspace(owner: &User, slug: &str) -> Workspace {
    let (workspace, _) = create_with_owner(owner.id, "Acme", slug).await.expect("a workspace");
    workspace
}

pub async fn join(workspace: &Workspace, user: &User, role: &str) {
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role,
    })
    .await
    .expect("a member");
}

pub async fn an_agent(workspace: &Workspace, name: &str) -> User {
    let agent = create!(User {
        name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;

    agent
}

pub async fn join_disabled(workspace: &Workspace, user: &User) {
    create!(WorkspaceMember {
        workspace_id: workspace.id,
        user_id: user.id,
        role: "member",
        removed_at: laravel::now(),
    })
    .await
    .expect("a disabled member");
}

pub async fn invite(workspace: &Workspace, inviter: &User, email: &str, token: &str) -> WorkspaceInvitation {
    create!(WorkspaceInvitation {
        workspace_id: workspace.id,
        email,
        role: "member",
        token_hash: WorkspaceInvitation::hash_token(token),
        invited_by: inviter.id,
        expires_at: laravel::now().plus(7.days()).timestamp(),
    })
    .await
    .expect("an invitation")
}

pub async fn last_sync_id(workspace: &Workspace) -> i64 {
    let workspace_id = workspace.id;
    db::query!("SELECT last_sync_id FROM workspaces WHERE id = {workspace_id}")
        .scalar::<i64>()
        .await
        .expect("a sync id")
        .expect("a workspace row")
}

pub async fn logged(workspace: &Workspace, subject: &str) -> Vec<Activity> {
    Activity::query()
        .filter(Activity::workspace_id.eq(workspace.id) & Activity::kind.starts_with(subject))
        .order_by(Activity::created_at.asc())
        .get()
        .await
        .expect("the activity")
}

pub async fn logged_kinds(workspace: &Workspace, subject: &str) -> Vec<String> {
    let rows = logged(workspace, subject).await;

    rows.into_iter().map(|row| row.kind).collect()
}
