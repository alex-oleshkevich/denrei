use app::models::{Runner, User, Workspace};
use laravel::model::create;

use crate::common::roster::an_agent;

pub async fn an_agent_with_runner(workspace: &Workspace, name: &str, status: &str) -> User {
    let agent = an_agent(workspace, name).await;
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
