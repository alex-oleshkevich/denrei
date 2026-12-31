use app::actions::runner_sessions::fail_prompt;
use app::models::{AgentSession, File, SessionEntry, SessionEntryKind, SessionStatus, User, Workspace};
use app::runner::{RunnerKey, RunnerRegistry};
use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

use crate::agent_sessions::{close_session, delegated_session, queue, send_message, set_session_status};
use crate::common::agents::an_agent_with_runner;
use crate::common::http::{a_file_row, a_project, an_api_key, an_issue, issue_url};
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

    async fn run_again(&self, app: &Application) -> TestResponse {
        app.post(run_again_url(self.session_id)).acting_as(&self.ada).await
    }

    async fn agents(&self, app: &Application) -> Value {
        app.get("/api/workspaces/acme/issues/PAY-1/agents")
            .acting_as(&self.ada)
            .await
            .assert_ok()
            .json()
    }

    async fn spend(&self, app: &Application) -> Value {
        app.get("/api/workspaces/acme/issues/PAY-1/spend")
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

    async fn assert_copies_wait(&self, file_id: Uuid) {
        let copies = waiting(self.session_id).await;
        let texts: Vec<&Value> = copies.iter().map(|copy| &copy.body["text"]).collect();
        assert_eq!(texts, ["Read the notes", "Try again"]);
        assert_eq!(copies[0].body["attachments"][0]["file_id"], json!(file_id));
        assert_eq!(copies[0].body["pull_request"], 7);
        assert_eq!(copies[0].body.get("usage_recorded"), None);
        let attached = File::find_or_fail(file_id).await.expect("the file");
        assert_eq!(attached.session_entry_id, Some(copies[0].id));
        let session = AgentSession::find_or_fail(self.session_id).await.expect("the session");
        assert_eq!(session.status, SessionStatus::Idle);
        assert!(session.closed_at.is_none());
    }
}

fn run_again_url(session_id: Uuid) -> String {
    format!("/api/workspaces/acme/sessions/{session_id}/run-again")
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

async fn use_tokens(session_id: Uuid, input: i64, output: i64, cache_read: i64, cost_micro_usd: Option<i64>) {
    let mut session = AgentSession::find_or_fail(session_id).await.expect("a session");
    update!(session {
        input_tokens: Some(input),
        output_tokens: Some(output),
        cache_read_tokens: Some(cache_read),
        cost_micro_usd,
    })
    .await
    .expect("usage");
}

// An issue shows what all its sessions used.
// GIVEN a session of PAY-1 with a cancelled turn that stored zeros
// WHEN a member reads the spend of PAY-1
// THEN the reply is null
// AND with usage in it, in a closed session of the same agent, and in one of a removed agent without a cost,
//   the reply sums all three and says that the cost is partial
// AND the spend of the project lists the same totals for PAY-1
#[laravel::test]
async fn an_issue_sums_the_spend_of_all_its_sessions(app: Application) {
    let delegation = a_delegation(&app).await;
    use_tokens(delegation.session_id, 0, 0, 0, Some(0)).await;
    assert_eq!(delegation.spend(&app).await, Value::Null);

    let gone = an_agent_with_runner(&delegation.acme, "Gone", "online").await;
    let closed = delegation
        .another_session(&delegation.builder, SessionStatus::Closed)
        .await;
    let uncosted = delegation.another_session(&gone, SessionStatus::Idle).await;
    remove_member(gone.id).await;
    use_tokens(delegation.session_id, 1000, 200, 5000, Some(1_500_000)).await;
    use_tokens(closed, 2000, 300, 0, Some(3_460_000)).await;
    use_tokens(uncosted, 500, 50, 100, None).await;

    let expected = json!({
        "issue_id": delegation.session["issue"]["issue_id"],
        "tokens": { "input": 3500, "output": 550, "cached_input": 5100 },
        "cost_usd": 4.96,
        "is_cost_partial": true,
    });
    assert_eq!(delegation.spend(&app).await, expected);
    let project_id = delegation.session["project"]["project_id"].as_str().expect("an id");
    app.get(format!("/api/workspaces/acme/projects/{project_id}/spend"))
        .acting_as(&delegation.ada)
        .await
        .assert_ok()
        .assert_exact_json(json!([expected]));
}

// A run that failed before the agent did anything can run again, and only while nothing else happens.
// GIVEN a delegated session whose first prompt failed while a second one waits
// WHEN a member runs it again, then when it is running, then after a thought, then after a reply
// THEN each reply is 409 "There is nothing to run again."
// AND with both prompts failed and no output, "can_run_again" is true
#[laravel::test]
async fn only_a_failed_run_without_output_can_run_again(app: Application) {
    let delegation = a_delegation(&app).await;
    queue(&app, &delegation.ada, &delegation.session, "Hurry").await;
    delegation.fail_next_prompt().await;

    delegation
        .run_again(&app)
        .await
        .assert_status(409)
        .assert_json(json!({ "message": "There is nothing to run again." }));

    delegation.fail_next_prompt().await;
    assert_eq!(delegation.agents(&app).await[0]["can_run_again"], true);

    set_session_status(&delegation.session, "running").await;
    delegation.run_again(&app).await.assert_status(409);
    set_session_status(&delegation.session, "error").await;

    for kind in [SessionEntryKind::Thought, SessionEntryKind::Reply] {
        delegation.entry(kind, json!({ "text": "Done." })).await;
        delegation.run_again(&app).await.assert_status(409);
    }
}

// Run again sends what the agent has not answered, however often it failed.
// GIVEN after a Stop, a prompt with a file and two equal prompts, each of which failed, in a closed session
// WHEN a member runs it again, both new prompts fail too, and the member runs it again
// THEN each time the reply is 204 and two new prompts wait in the old order, with text and file
// AND the session is open with no pending stop, and the copies keep "pull_request" without "usage_recorded"
#[laravel::test]
async fn running_again_queues_each_unanswered_prompt_once(app: Application) {
    let delegation = a_delegation(&app).await;
    let session_id = delegation.session_id;
    delegation.fail_next_prompt().await;
    let stop = json!({ "holds_queue": false, "is_pending": true });
    delegation.entry(SessionEntryKind::Stop, stop).await;
    let file = a_file_row(&delegation.acme, &delegation.ada, "notes.txt", "text/plain").await;
    let with_file = json!({ "text": "Read the notes", "file_ids": [file.id] });
    send_message(&app, &delegation.ada, &delegation.session, with_file)
        .await
        .assert_status(202);
    queue(&app, &delegation.ada, &delegation.session, "Try again").await;
    queue(&app, &delegation.ada, &delegation.session, "Try again").await;
    for _ in 0..3 {
        delegation.fail_next_prompt().await;
    }
    db::query!(
        "UPDATE session_entries SET body = body || jsonb_build_object('usage_recorded', true, 'pull_request', 7) WHERE session_id = {session_id} AND kind = 'prompt'"
    )
    .statement()
    .await
    .expect("recorded usage");
    close_session(&delegation.session).await;

    for _ in 0..2 {
        delegation.run_again(&app).await.assert_status(204);
        delegation.assert_copies_wait(file.id).await;

        delegation.fail_next_prompt().await;
        delegation.fail_next_prompt().await;
    }

    let stop = SessionEntry::first_where(
        SessionEntry::session_id.eq(session_id) & SessionEntry::kind.eq(SessionEntryKind::Stop),
    )
    .await
    .expect("a query")
    .expect("the stop");
    assert_eq!(stop.body["is_pending"], false);
}

// An agent must not restart itself, and nobody outside may.
// GIVEN a failed session
// WHEN a write API key of the owner, an outsider, and, after the agent is removed, the owner run it again
// THEN the replies are 403, 404 and 409, and no prompt waits
#[laravel::test]
async fn running_again_is_refused_to_keys_outsiders_and_removed_agents(app: Application) {
    let delegation = a_delegation(&app).await;
    delegation.fail_next_prompt().await;
    let token = an_api_key(&app, &delegation.ada, "write").await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "other").await;
    let url = run_again_url(delegation.session_id);

    app.post(&url).token(&token).await.assert_forbidden();
    app.post(&url).acting_as(&outsider).await.assert_not_found();
    remove_member(delegation.builder.id).await;
    delegation.run_again(&app).await.assert_status(409);

    assert!(waiting(delegation.session_id).await.is_empty());
}
