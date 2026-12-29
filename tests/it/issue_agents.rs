use app::actions::runner_sessions::fail_prompt;
use app::models::{AgentSession, SessionEntry, SessionEntryKind, SessionStatus, User, Workspace};
use app::runner::{RunnerKey, RunnerRegistry};
use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

use crate::agent_sessions::{delegated_session, queue, set_session_status};
use crate::common::agents::an_agent_with_runner;
use crate::common::http::{a_project, an_issue, issue_url};
use crate::common::roster::{a_user, a_workspace};

struct Delegation {
    ada: User,
    acme: Workspace,
    builder: User,
    session: Value,
    session_id: Uuid,
    key: RunnerKey,
    generation: u64,
}

async fn a_delegation(app: &Application) -> Delegation {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder", "online").await;
    let project = a_project(app, "acme", &ada, "PAY").await;
    let issue = an_issue(app, "acme", &project, &ada, "Fix the login").await;
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "delegate_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session = delegated_session(app, &ada).await;
    let session_id = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
    let key = RunnerKey {
        workspace_id: acme.id,
        user_id: builder.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);

    Delegation {
        ada,
        acme,
        builder,
        session,
        session_id,
        key,
        generation,
    }
}

impl Delegation {
    async fn fail_next_prompt(&self) {
        let prompt = waiting(self.session_id).await.remove(0);
        fail_prompt(&self.key, self.generation, self.session_id, prompt.id)
            .await
            .expect("a failure report");
    }

    async fn agents(&self, app: &Application) -> Value {
        app.get("/api/workspaces/acme/issues/PAY-1/agents")
            .acting_as(&self.ada)
            .await
            .assert_ok()
            .json()
    }

    async fn entry(&self, kind: SessionEntryKind, body: Value) {
        create!(SessionEntry {
            workspace_id: self.acme.id,
            session_id: self.session_id,
            kind,
            body,
            sent_at: laravel::now(),
        })
        .await
        .expect("an entry");
    }

    async fn another_session(&self, agent: &User, status: SessionStatus) -> Uuid {
        let delegated = AgentSession::find_or_fail(self.session_id).await.expect("a session");

        create!(AgentSession {
            workspace_id: self.acme.id,
            agent_id: agent.id,
            project_id: delegated.project_id,
            issue_id: delegated.issue_id,
            loop_id: None,
            started_by_id: self.ada.id,
            title: "PAY-1",
            status,
            last_activity_at: laravel::now(),
            started_at: laravel::now(),
            closed_at: (status == SessionStatus::Closed).then(laravel::now),
        })
        .await
        .expect("a session")
        .id
    }
}

async fn waiting(session_id: Uuid) -> Vec<SessionEntry> {
    SessionEntry::query()
        .filter(
            SessionEntry::session_id.eq(session_id)
                & SessionEntry::kind.eq(SessionEntryKind::Prompt)
                & SessionEntry::sent_at.is_null(),
        )
        .order_by(SessionEntry::queue_position.asc())
        .get()
        .await
        .expect("a query")
}

async fn remove_member(user_id: Uuid) {
    db::query!("UPDATE workspace_members SET removed_at = now() WHERE user_id = {user_id}")
        .statement()
        .await
        .expect("a removal");
}

// Each agent of an issue shows once, with the session that matters.
// GIVEN the delegate with a waiting and a newer closed session, a second agent with a running, an open and a
//   closed one, and a removed agent with one
// WHEN a member reads the agents of PAY-1
// THEN there are two entries, the delegate first
// AND the delegate shows its open session, waiting, and the second agent its running one
// AND an idle session whose last reply ends with a question shows the question
#[laravel::test]
async fn an_issue_lists_one_session_for_each_agent(app: Application) {
    let delegation = a_delegation(&app).await;
    let reviewer = an_agent_with_runner(&delegation.acme, "Reviewer", "online").await;
    let gone = an_agent_with_runner(&delegation.acme, "Gone", "online").await;
    delegation
        .another_session(&delegation.builder, SessionStatus::Closed)
        .await;
    let running = delegation.another_session(&reviewer, SessionStatus::Running).await;
    delegation.another_session(&reviewer, SessionStatus::Idle).await;
    delegation.another_session(&reviewer, SessionStatus::Closed).await;
    delegation.another_session(&gone, SessionStatus::Idle).await;
    remove_member(gone.id).await;

    let agents = delegation.agents(&app).await;

    assert_eq!(agents.as_array().expect("a list").len(), 2);
    assert_eq!(agents[0]["session_id"], json!(delegation.session_id));
    assert_eq!(agents[0]["is_waiting"], true);
    assert_eq!(agents[1]["session_id"], json!(running));
    assert_eq!(agents[1]["is_waiting"], false);

    delegation.fail_next_prompt().await;
    let reply = json!({ "text": "All green.\n\nDone. Shall I merge it?" });
    delegation.entry(SessionEntryKind::Reply, reply).await;
    set_session_status(&delegation.session, "idle").await;

    assert_eq!(delegation.agents(&app).await[0]["question"], "Shall I merge it?");
}

// A run that failed before the agent did anything can run again.
// GIVEN a delegated session with a second prompt waiting
// WHEN the first prompt fails, then the second, then the agent replies
// THEN "can_run_again" is false, then true, then false
#[laravel::test]
async fn only_a_failed_run_without_output_can_run_again(app: Application) {
    let delegation = a_delegation(&app).await;
    queue(&app, &delegation.ada, &delegation.session, "Hurry").await;

    delegation.fail_next_prompt().await;
    assert_eq!(delegation.agents(&app).await[0]["can_run_again"], false);

    delegation.fail_next_prompt().await;
    assert_eq!(delegation.agents(&app).await[0]["can_run_again"], true);

    delegation
        .entry(SessionEntryKind::Reply, json!({ "text": "Done." }))
        .await;
    assert_eq!(delegation.agents(&app).await[0]["can_run_again"], false);
}
