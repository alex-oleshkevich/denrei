use app::models::{Runner, User, UserKind, Workspace};
use laravel::model::create;

use crate::roster::join;

pub async fn an_agent_with_runner(workspace: &Workspace, name: &str, status: &str) -> User {
    let agent = create!(User {
        name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;
    create!(Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name: "laptop",
        status,
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");

    agent
}
