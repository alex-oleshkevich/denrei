use crate::common::mcp;

use crate::runner_socket::{
    Socket, World, answer, app_with_slow_pings, error_bodies, hello_listing, next_json, next_prompt, running_session,
    send_hello, send_state, when_status, world,
};

use app::actions::agent_sessions::{NewPrompt, send_prompt};
use app::actions::connections::create_api_key;
use app::models::{AgentSession, SessionEntry, SessionEntryKind, SessionStatus, User};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use serde_json::Value;

use mcp::{failure_text, tool};

async fn ask(app: &Application, token: &str, session_id: Uuid) -> Value {
    let arguments = json!({
        "question": "Which currency?",
        "options": [{ "label": "EUR" }, { "label": "USD" }],
        "recommended": 0,
        "session": session_id,
    });

    tool(app, token, "question_ask", arguments).await
}

async fn end_turn(runner: &mut Socket, session: &AgentSession) {
    let state = json!({ "session_id": session.id, "state": "idle", "stop_reason": "end_turn" });
    send_state(runner, state).await;
}

async fn entries(session_id: Uuid) -> Vec<SessionEntry> {
    SessionEntry::query()
        .filter(SessionEntry::session_id.eq(session_id))
        .get()
        .await
        .expect("entries")
}

#[laravel::test(app = app_with_slow_pings)]
async fn a_question_accepts_multiple_choices(app: Application) {
    let world = world(app.clone()).await;
    let owner = User::find_or_fail(world.owner_id).await.expect("the owner");
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(&world, agent.id).await;
    let asked = tool(
        &app,
        &token,
        "question_ask",
        json!({
            "question": "Which currencies?", "options": [{"label":"EUR"}, {"label":"USD"}],
            "recommended": 0, "multi_select": true, "session": session.id
        }),
    )
    .await;
    assert_eq!(asked["structuredContent"]["asked"], true, "{asked}");
    let question = entries(session.id).await.remove(0);
    assert_eq!(question.body["multi_select"], true);
    end_turn(&mut runner, &session).await;
    when_status(session.id, SessionStatus::Asking).await;

    app.post(format!("/api/workspaces/acme/sessions/{}/messages", session.id))
        .json(json!({"text":"EUR, USD", "file_ids":[], "question_id":question.id}))
        .acting_as(&owner)
        .await
        .assert_status(202);
    let prompt = next_prompt(&mut runner).await;
    assert_eq!(
        prompt["params"]["text"],
        "[This answers your question: Which currencies?]\n\nEUR, USD"
    );
}

async fn an_asking_session(app: &Application, world: &World) -> (Socket, AgentSession, String) {
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let mut runner = world.online(&token, "laptop").await;
    let session = running_session(world, agent.id).await;
    let asked = ask(app, &token, session.id).await;
    assert_eq!(asked["structuredContent"]["asked"], true, "{asked}");
    end_turn(&mut runner, &session).await;
    when_status(session.id, SessionStatus::Asking).await;

    (runner, session, token)
}

// A question rests the session until a member answers it.
// GIVEN a running session whose agent asked "Which currency?" with two options and ended its turn
// WHEN its runner connects again with no running session, and then a member answers "EUR"
// THEN the session stays asking with no error, and the member's waiting list has the question
// AND the runner gets the answer with its question
// AND a second answer to the same question is refused with 409
#[laravel::test(app = app_with_slow_pings)]
async fn a_question_waits_for_a_members_answer(app: Application) {
    let world = world(app.clone()).await;
    let owner = User::find_or_fail(world.owner_id).await.expect("the owner");
    let (runner, session, token) = an_asking_session(&app, &world).await;
    let overview: Value = app
        .get("/api/workspaces/acme/overview")
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(overview["waiting"][0]["question"], "Which currency?", "{overview}");

    drop(runner);
    let mut runner = world.runner(&token).await.expect("an upgrade");
    send_hello(&mut runner, hello_listing(json!([]))).await;
    let reply = next_json(&mut runner).await;
    assert!(reply["result"].is_object(), "{reply}");
    when_status(session.id, SessionStatus::Asking).await;
    assert!(error_bodies(session.id).await.is_empty());

    let question_id = entries(session.id).await[0].id;
    let url = format!("/api/workspaces/acme/sessions/{}/messages", session.id);
    let message = json!({ "text": "EUR", "file_ids": [], "question_id": question_id });
    app.post(&url)
        .json(message.clone())
        .acting_as(&owner)
        .await
        .assert_status(202);
    let prompt = next_prompt(&mut runner).await;
    assert_eq!(
        prompt["params"]["text"],
        "[This answers your question: Which currency?]\n\nEUR"
    );
    answer(&mut runner, &prompt, json!({})).await;

    let again: Value = app
        .post(&url)
        .json(message)
        .acting_as(&owner)
        .await
        .assert_status(409)
        .json();
    assert_eq!(again["message"], "This question is already answered.");
}

// Only the session's own agent asks, and only a person answers.
// GIVEN a running session of the agent "Builder"
// WHEN Builder's API key asks, then another agent's runner asks naming the session
// THEN both are refused and the session has no entry
// AND when Builder asks and then answers its own question, the answer is refused with 403 and stores nothing
#[laravel::test(app = app_with_slow_pings)]
async fn a_refused_question_or_answer_stores_nothing(app: Application) {
    let world = world(app.clone()).await;
    let workspace_id = world.workspace.id;
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let (_, _, other_token) = world.agent_connection("Reviewer", world.owner_id).await;
    let (_, key) = create_api_key(workspace_id, agent.id, "terminal", "write", None, None)
        .await
        .expect("a key");
    let session = running_session(&world, agent.id).await;

    for (token, message) in [
        (
            &key,
            "Only an agent in a running Denrei session can ask here. Use an issue or a comment.",
        ),
        (&other_token, "You have no running session with this id."),
    ] {
        assert_eq!(failure_text(&ask(&app, token, session.id).await), message);
    }
    assert!(entries(session.id).await.is_empty());

    ask(&app, &token, session.id).await;
    let question_id = entries(session.id).await[0].id;
    let prompt = NewPrompt {
        question_id: Some(question_id),
        ..NewPrompt::queued("EUR")
    };
    let refused = send_prompt(workspace_id, session.id, agent.id, prompt)
        .await
        .expect_err("an agent's answer");

    assert_eq!(refused.status().as_u16(), 403);
    let stored = entries(session.id).await;
    assert_eq!(stored.len(), 1);
    assert_eq!(stored[0].body["answer"], Value::Null);
}

// An answer is a person's decision that the agent waits for, not one more waiting message.
// GIVEN a session with an open question, a message from an agent that waits for the runner, and then a member's "EUR"
// WHEN the agent edits, removes or moves a waiting message
// THEN each is refused with 403, and "EUR" still goes first
#[laravel::test(app = app_with_slow_pings)]
async fn an_answer_goes_first_and_no_agent_changes_it(app: Application) {
    let world = world(app.clone()).await;
    let owner = User::find_or_fail(world.owner_id).await.expect("the owner");
    let (agent, _, token) = world.agent_connection("Builder", world.owner_id).await;
    let session = running_session(&world, agent.id).await;
    ask(&app, &token, session.id).await;
    let mut entry_ids = Vec::new();
    for (sender, text) in [(&agent, "CI failed"), (&owner, "EUR")] {
        let sent = send_prompt(world.workspace.id, session.id, sender.id, NewPrompt::queued(text)).await;
        entry_ids.push(sent.expect("a message"));
    }
    let url = |entry_id: Uuid| format!("/api/workspaces/acme/sessions/{}/messages/{entry_id}", session.id);

    for (entry_id, change) in [
        (entry_ids[1], json!({ "text": "USD" })),
        (entry_ids[0], json!({ "position": 0 })),
    ] {
        app.patch(url(entry_id))
            .json(change)
            .acting_as(&agent)
            .await
            .assert_status(403);
    }
    app.delete(url(entry_ids[1])).acting_as(&agent).await.assert_status(403);

    let mut waiting = entries(session.id).await;
    waiting.retain(|entry| entry.kind == SessionEntryKind::Prompt);
    waiting.sort_by_key(|entry| entry.queue_position);
    let texts: Vec<&Value> = waiting.iter().map(|entry| &entry.body["text"]).collect();
    assert_eq!(texts, ["EUR", "CI failed"]);
}

// A message that no person sent leaves the question open.
// GIVEN a session asking "Which currency?"
// WHEN an agent sends it the message "CI failed", and the runner takes it and ends the turn
// THEN the session is asking again and the question has no answer
#[laravel::test(app = app_with_slow_pings)]
async fn a_message_from_no_person_leaves_the_question_open(app: Application) {
    let world = world(app.clone()).await;
    let (mut runner, session, _) = an_asking_session(&app, &world).await;

    send_prompt(
        world.workspace.id,
        session.id,
        session.agent_id,
        NewPrompt::queued("CI failed"),
    )
    .await
    .expect("a message");
    let prompt = next_prompt(&mut runner).await;
    answer(&mut runner, &prompt, json!({})).await;
    when_status(session.id, SessionStatus::Running).await;
    end_turn(&mut runner, &session).await;

    when_status(session.id, SessionStatus::Asking).await;
    let question = entries(session.id)
        .await
        .into_iter()
        .find(|entry| entry.kind == SessionEntryKind::Question)
        .expect("a question");
    assert_eq!(question.body["answer"], Value::Null);
}
