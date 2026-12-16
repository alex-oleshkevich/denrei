#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::agent_sessions::close_idle_sessions;
use app::actions::files::{MAX_ATTACHMENTS_PER_MESSAGE, SESSION_IMAGE_LIMIT_BYTES, TEXT_LIMIT_BYTES, sweep_files};
use app::actions::runners::delete_runner;
use app::models::{
    AgentSession, File, Reference, ReferenceKind, SessionEntry, SessionEntryKind, SessionStatus, SteerState, User,
    UserKind, Workspace,
};
use app::runner::{AgentChoice, AgentOptions, RunnerKey, RunnerRegistry};
use http::{a_project, an_issue, an_uploaded_file, confirm, issue_url, put_bytes, request_upload};
use laravel::db;
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::{Value, json};

fn sessions_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/sessions")
}

async fn an_agent_with_runner(workspace: &Workspace, name: &str) -> User {
    let agent = create!(User {
        name: name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;
    create!(app::models::Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name: "laptop",
        status: "disconnected",
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner");

    agent
}

async fn go_online(workspace: &Workspace, agent: &User) -> RunnerKey {
    let key = RunnerKey {
        workspace_id: workspace.id,
        user_id: agent.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    registry.register(key.clone(), sender);

    key
}

async fn start(app: &Application, user: &User, agent: &User, text: &str) -> Value {
    app.post(sessions_url("acme"))
        .json(json!({ "text": text, "file_ids": [], "agent_id": agent.id }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn age(session_id: &str, days: i64) {
    db::query!(
        "UPDATE agent_sessions SET last_activity_at = now() - make_interval(days => {days}::int) WHERE id = {session_id}::uuid"
    )
    .statement()
    .await
    .expect("an update");
}

fn session_target(session: &Value) -> String {
    format!(
        "{}/{}",
        sessions_url("acme"),
        session["session_id"].as_str().expect("an id")
    )
}

async fn session_row(session: &Value) -> AgentSession {
    AgentSession::find_or_fail(
        session["session_id"]
            .as_str()
            .expect("an id")
            .parse::<laravel::str::Uuid>()
            .expect("a uuid"),
    )
    .await
    .expect("a session")
}

// GIVEN an agent with a runner that is offline
// WHEN a member starts a session with a multi-line prompt and then lists and opens it
// THEN the session is created with the first line as its title and a queued prompt entry,
// the list and detail show an offline runner, and the live hub records one change
#[laravel::test]
async fn a_session_starts_with_a_queued_prompt_and_an_offline_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let before = last_sync_id(&acme).await;

    let session = start(&app, &ada, &builder, "Fix the login\nthen add a test").await;

    assert_eq!(last_sync_id(&acme).await, before + 1);
    let listed = app.get(sessions_url("acme")).acting_as(&ada).await.assert_ok().json();
    assert_eq!(listed[0]["title"], "Fix the login");
    assert_eq!(listed[0]["agent"]["name"], "Builder");
    assert_eq!(listed[0]["runner"]["is_online"], false);
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["status"], "idle");
    assert_eq!(detail["steps"], json!([]));
    assert_eq!(detail["commands"], json!([]));
    assert_eq!(detail["has_earlier"], false);
    assert_eq!(detail["entries"][0]["kind"], "prompt");
    assert_eq!(detail["entries"][0]["text"], "Fix the login\nthen add a test");
    assert_eq!(detail["entries"][0]["is_queued"], true);
    assert_eq!(detail["entries"][0]["author"]["name"], "Ada");
}

// GIVEN an agent without a runner, a human as the agent and a prompt of only spaces
// WHEN a member starts a session with each
// THEN every one is 422 and no session exists
#[laravel::test]
async fn a_session_needs_an_agent_with_a_runner_and_a_prompt(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let runnerless = create!(User {
        name: "Idle",
        email: "idle@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&acme, &runnerless, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;

    for (agent, text) in [(&runnerless, "Hello"), (&builder, "   \n ")] {
        app.post(sessions_url("acme"))
            .json(json!({ "text": text, "file_ids": [], "agent_id": agent.id }))
            .acting_as(&ada)
            .await
            .assert_unprocessable();
    }

    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": ada.id }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    assert_eq!(AgentSession::query().count().await.expect("a count"), 0);
}

// GIVEN a session in "acme" and a member of "beta"
// WHEN the outsider lists, opens, prompts and sets options
// THEN every request is 404
#[laravel::test]
async fn another_workspaces_member_gets_404_for_a_session(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&bob, "beta").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let target = format!(
        "/api/workspaces/beta/sessions/{}",
        session["session_id"].as_str().expect("an id")
    );

    app.get(sessions_url("acme")).acting_as(&bob).await.assert_not_found();
    app.get(&target).acting_as(&bob).await.assert_not_found();
    app.post(format!("{target}/messages"))
        .json(json!({ "text": "Hi", "file_ids": [] }))
        .acting_as(&bob)
        .await
        .assert_not_found();
    app.patch(&target)
        .json(json!({ "model": null, "effort": null }))
        .acting_as(&bob)
        .await
        .assert_not_found();
    let listed = app.get(sessions_url("beta")).acting_as(&bob).await.assert_ok().json();
    assert_eq!(listed, json!([]));
}

// GIVEN an open session whose runner is offline
// WHEN a member sends a prompt
// THEN the answer is 202, the entry is queued and the session's activity moves
#[laravel::test]
async fn a_prompt_to_an_offline_session_is_queued(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    age(session["session_id"].as_str().expect("an id"), 1).await;
    let before = session_row(&session).await.last_activity_at;

    app.post(format!("{}/messages", session_target(&session)))
        .json(json!({ "text": "And another thing", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_status(202);

    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["entries"][1]["text"], "And another thing");
    assert_eq!(detail["entries"][1]["is_queued"], true);
    assert!(session_row(&session).await.last_activity_at > before);
}

// GIVEN a session idle for 4 days in a workspace that closes after 3 and one idle for 2 days
// WHEN the sweep runs
// THEN only the older one is closed with closed_at set, a change is recorded, and prompts and
// option changes to it are 409
#[laravel::test]
async fn the_sweep_closes_a_session_idle_past_the_limit(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let (stale, fresh) = (
        start(&app, &ada, &builder, "Old").await,
        start(&app, &ada, &builder, "New").await,
    );
    age(stale["session_id"].as_str().expect("an id"), 4).await;
    age(fresh["session_id"].as_str().expect("an id"), 2).await;
    let before = last_sync_id(&acme).await;

    close_idle_sessions().await.expect("a sweep");

    let closed = session_row(&stale).await;
    assert_eq!(closed.status, SessionStatus::Closed);
    assert!(closed.closed_at.is_some());
    assert_eq!(session_row(&fresh).await.status, SessionStatus::Idle);
    assert_eq!(last_sync_id(&acme).await, before + 1);
    app.post(format!("{}/messages", session_target(&stale)))
        .json(json!({ "text": "Hi", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_status(409);
    app.patch(session_target(&stale))
        .json(json!({ "model": null, "effort": null }))
        .acting_as(&ada)
        .await
        .assert_status(409);
}

// GIVEN a workspace that closes sessions after 1 day
// WHEN a session idle for 2 days is swept
// THEN it is closed
#[laravel::test]
async fn the_sweep_uses_the_workspaces_own_limit(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    app.patch("/api/workspaces/acme")
        .json(json!({ "session_close_days": 1 }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session = start(&app, &ada, &builder, "Hello").await;
    age(session["session_id"].as_str().expect("an id"), 2).await;

    close_idle_sessions().await.expect("a sweep");

    assert_eq!(session_row(&session).await.status, SessionStatus::Closed);
}

// B2
// GIVEN an agent with a disconnected runner, one open and one closed session, and a second agent's session
// WHEN the runner is deleted
// THEN the agent's open session closes in the same change as the runner and the other session is untouched
#[laravel::test]
async fn deleting_a_runner_closes_its_agents_open_sessions(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let (builder, other) = (
        an_agent_with_runner(&acme, "Builder").await,
        an_agent_with_runner(&acme, "Other").await,
    );
    let (mine, theirs) = (
        start(&app, &ada, &builder, "Mine").await,
        start(&app, &ada, &other, "Theirs").await,
    );
    let runner = app::models::Runner::first_where(app::models::Runner::user_id.eq(builder.id))
        .await
        .expect("a query")
        .expect("a runner");
    let before = last_sync_id(&acme).await;

    delete_runner(acme.id, runner.id).await.expect("a delete");

    let closed = session_row(&mine).await;
    assert_eq!(closed.status, SessionStatus::Closed);
    assert!(closed.closed_at.is_some());
    assert_eq!(session_row(&theirs).await.status, SessionStatus::Idle);
    assert_eq!(last_sync_id(&acme).await, before + 1);
    let detail = app.get(session_target(&mine)).acting_as(&ada).await.assert_ok().json();
    assert_eq!(detail["runner"], Value::Null);
}

// GIVEN a connected runner that offers model "fast" and effort "low"
// WHEN a member sets the model to "fast", then to "slow", and then the effort to "max"
// THEN the first is 200 with an options entry and the stored model, and the others are 422
#[laravel::test]
async fn options_must_be_offered_by_the_connected_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let key = RunnerKey {
        workspace_id: acme.id,
        user_id: builder.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);
    let choice = |id: &str| AgentChoice {
        id: id.to_owned(),
        name: id.to_owned(),
    };
    registry.set_options(
        &key,
        generation,
        AgentOptions {
            models: vec![choice("fast")],
            efforts: vec![choice("low")],
            modes: Vec::new(),
        },
    );

    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.patch(session_target(&session))
        .json(json!({ "model": "slow", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": "max" }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert_eq!(session_row(&session).await.model.as_deref(), Some("fast"));
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["runner"]["is_online"], true);
    assert_eq!(detail["entries"][0]["kind"], "options");
    assert_eq!(detail["entries"][0]["before"], "default");
    assert_eq!(detail["entries"][0]["after"], "fast");
    assert_eq!(detail["entries"][0]["by"]["name"], "Ada");
    assert_eq!(SessionEntry::query().count().await.expect("a count"), 2);

    let choices = app
        .get("/api/workspaces/acme/agent-choices")
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(choices[0]["name"], "Builder");
    assert_eq!(choices[0]["runner"]["models"][0]["id"], "fast");
    assert_eq!(choices[0]["runner"]["efforts"][0]["id"], "low");
}

// GIVEN an agent whose runner is offline
// WHEN a member lists agent choices
// THEN the agent comes with its runner and empty models and efforts
#[laravel::test]
async fn an_offline_runner_offers_no_choices(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    an_agent_with_runner(&acme, "Builder").await;

    let choices = app
        .get("/api/workspaces/acme/agent-choices")
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(choices[0]["runner"]["is_online"], false);
    assert_eq!(choices[0]["runner"]["models"], json!([]));
    assert_eq!(choices[0]["runner"]["efforts"], json!([]));
}

// GIVEN a workspace with the default of 3 days
// WHEN a member patches session_close_days to 7, 30, 5 and 0, and an outsider patches 1
// THEN 7 and 30 are saved, 5 and 0 are 422 and leave 30, and the outsider gets 404
#[laravel::test]
async fn any_member_sets_the_close_days_to_an_allowed_value(app: Application) {
    let (ada, bob, outsider) = (
        a_user("ada@example.com").await,
        a_user("bob@example.com").await,
        a_user("out@example.com").await,
    );
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    assert_eq!(acme.session_close_days, 3);
    let patch = |user: &User, days: i64| {
        app.patch("/api/workspaces/acme")
            .json(json!({ "session_close_days": days }))
            .acting_as(user)
    };

    let saved = patch(&bob, 7).await.assert_ok().json();
    assert_eq!(saved["session_close_days"], 7);
    patch(&ada, 30).await.assert_ok();
    patch(&ada, 5).await.assert_unprocessable();
    patch(&ada, 0).await.assert_unprocessable();
    patch(&outsider, 1).await.assert_not_found();

    let workspace = app.get("/api/workspaces/acme").acting_as(&ada).await.assert_ok().json();
    assert_eq!(workspace["session_close_days"], 30);
}

async fn a_file(workspace: &Workspace, uploader: &User, mime: &str, size: i64) -> File {
    create!(File {
        workspace_id: workspace.id,
        uploader_id: uploader.id,
        disk: laravel::config().filesystems.default.clone(),
        path: format!("files/{}/{}", workspace.id, uuid()),
        name: "notes.txt",
        mime,
        size,
    })
    .await
    .expect("a file row")
}

async fn start_with_files(app: &Application, user: &User, agent: &User, file_ids: &[Uuid]) -> TestResponse {
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Look at these", "file_ids": file_ids, "agent_id": agent.id }))
        .acting_as(user)
        .await
}

// GIVEN a member
// WHEN the member uploads a text file under 1 MiB, and asks for an upload of a text file over 1 MiB
// THEN the file is stored as text/plain with its original name and the oversized one is 422
#[laravel::test]
async fn a_text_file_uploads_as_text_plain_up_to_one_mib(app: Application) {
    http::fake_default_disk();
    let ada = a_user("ada@example.com").await;
    a_workspace(&ada, "acme").await;

    let upload = request_upload(&app, &ada, "text/plain", 20).await;
    put_bytes(&app, &upload, 20).await;
    let file = confirm(&app, &ada, &upload["path"], "main.rs", "text/plain")
        .await
        .assert_created()
        .json();

    assert_eq!(file["mime"], "text/plain");
    assert_eq!(file["name"], "main.rs");
    app.post("/api/workspaces/acme/uploads")
        .json(json!({ "mime": "text/plain", "size": TEXT_LIMIT_BYTES + 1 }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["size"]);
}

// GIVEN an image over 5 MiB, a text file over 1 MiB, a PDF, a file of another workspace and eleven small files
// WHEN a member starts a session or sends a message with each of them
// THEN every one is 422 on file_ids and nothing is stored
#[laravel::test]
async fn a_prompt_refuses_files_that_break_the_attachment_rules(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let globex = a_workspace(&ada, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let mut refused = vec![
        vec![a_file(&acme, &ada, "image/png", SESSION_IMAGE_LIMIT_BYTES + 1).await.id],
        vec![a_file(&acme, &ada, "text/plain", TEXT_LIMIT_BYTES + 1).await.id],
        vec![a_file(&acme, &ada, "application/pdf", 10).await.id],
        vec![a_file(&globex, &ada, "image/png", 10).await.id],
    ];
    let mut eleven = Vec::new();
    for _ in 0..=MAX_ATTACHMENTS_PER_MESSAGE {
        eleven.push(a_file(&acme, &ada, "text/plain", 10).await.id);
    }
    refused.push(eleven);

    for file_ids in &refused {
        start_with_files(&app, &ada, &builder, file_ids)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
        app.post(format!("{}/messages", session_target(&session)))
            .json(json!({ "text": "More", "file_ids": file_ids }))
            .acting_as(&ada)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
    }

    assert_eq!(AgentSession::query().count().await.expect("a count"), 1);
    assert_eq!(SessionEntry::query().count().await.expect("a count"), 1);
}

// GIVEN a png and a text file uploaded by a member
// WHEN the member starts a session with both, and then tries to attach the png again
// THEN the prompt entry lists both attachments, each file links to that entry and survives the sweep
// AND the second attachment is 422
#[laravel::test]
async fn attachments_link_to_their_prompt_entry(app: Application) {
    http::fake_default_disk();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let png = an_uploaded_file(&app, &ada, "shot.png", "image/png", 30).await;
    let text = an_uploaded_file(&app, &ada, "log.txt", "text/plain", 20).await;
    let file_ids = [png["file_id"].clone(), text["file_id"].clone()];

    let response = app
        .post(sessions_url("acme"))
        .json(json!({ "text": "Look", "file_ids": file_ids, "agent_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_created()
        .json();

    let detail = app
        .get(session_target(&response))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    let entry = &detail["entries"][0];
    assert_eq!(
        entry["attachments"],
        json!([
            { "file_id": png["file_id"], "name": "shot.png", "mime": "image/png", "size_bytes": 30 },
            { "file_id": text["file_id"], "name": "log.txt", "mime": "text/plain", "size_bytes": 20 },
        ])
    );
    db::query!("UPDATE files SET created_at = now() - interval '3 days'")
        .statement()
        .await
        .expect("an update");
    sweep_files().await.expect("a sweep");
    for file in [&png, &text] {
        let row = http::file_with_id(file).await;
        assert_eq!(
            row.session_entry_id.map(|id| id.to_string()),
            entry["entry_id"].as_str().map(str::to_owned)
        );
        assert!(row.deleted_at.is_none());
    }
    app.post(format!("{}/messages", session_target(&response)))
        .json(json!({ "text": "Again", "file_ids": [png["file_id"]] }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_ids"]);
}

async fn delegated_session(app: &Application, ada: &User) -> Value {
    let sessions = app.get(sessions_url("acme")).acting_as(ada).await.assert_ok().json();
    assert_eq!(sessions.as_array().expect("a list").len(), 1);

    sessions[0].clone()
}

// GIVEN an issue and an agent whose runner is online, then one whose runner is offline
// WHEN a member delegates the issue to each
// THEN each gets an idle session of the issue's project, titled "PAY-1: <title>" or "PAY-2: <title>",
// with the issue prompt queued, and the summary names the issue
#[laravel::test]
async fn delegating_an_issue_opens_an_idle_session_with_a_queued_prompt(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let (online, offline) = (
        an_agent_with_runner(&acme, "Online").await,
        an_agent_with_runner(&acme, "Offline").await,
    );
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    registry.register(
        RunnerKey {
            workspace_id: acme.id,
            user_id: online.id,
        },
        sender,
    );
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let first = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let second = an_issue(&app, "acme", &project, &ada, "Fix the logout").await;

    app.patch(issue_url("acme", &project, &first))
        .json(json!({ "delegate_id": online.id }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session = delegated_session(&app, &ada).await;
    assert_eq!(session["runner"]["is_online"], true);
    app.patch(issue_url("acme", &project, &second))
        .json(json!({ "delegate_id": offline.id }))
        .acting_as(&ada)
        .await
        .assert_ok();

    let sessions = app.get(sessions_url("acme")).acting_as(&ada).await.assert_ok().json();
    for (title, key, agent, is_online) in [
        ("PAY-1: Fix the login", "PAY-1", "Online", true),
        ("PAY-2: Fix the logout", "PAY-2", "Offline", false),
    ] {
        let listed = sessions
            .as_array()
            .expect("a list")
            .iter()
            .find(|session| session["title"] == title)
            .expect("a delegated session");
        assert_eq!(listed["agent"]["name"], agent);
        assert_eq!(listed["runner"]["is_online"], is_online);
        assert_eq!(listed["issue"]["key"], key);
        assert_eq!(listed["project"]["key"], "PAY");
        let detail = app.get(session_target(listed)).acting_as(&ada).await.assert_ok().json();
        assert_eq!(detail["status"], "idle");
        assert_eq!(detail["entries"][0]["is_queued"], true);
        assert!(
            detail["entries"][0]["text"]
                .as_str()
                .expect("a text")
                .starts_with(title)
        );
    }
}

// GIVEN an agent and an issue created with that agent as delegate and a 255-character title
// WHEN the session list loads
// THEN the session title is cut to 256 characters
#[laravel::test]
async fn a_delegated_session_title_is_capped_at_256_characters(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;

    app.post(http::issues_url("acme", &project))
        .json(json!({ "title": "x".repeat(255), "type": "task", "delegate_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_created();

    let session = delegated_session(&app, &ada).await;
    assert_eq!(session["title"].as_str().expect("a title").chars().count(), 256);
    assert!(session["title"].as_str().expect("a title").starts_with("PAY-1: xxx"));
}

// GIVEN an issue delegated to an agent, whose first session is closed and whose second is open
// WHEN a member comments mentioning the agent
// THEN the comment becomes a queued prompt of the open session only
#[laravel::test]
async fn a_mention_continues_the_agents_open_session_on_the_issue(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    go_online(&acme, &builder).await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let url = issue_url("acme", &project, &issue);
    for delegate in [json!(builder.id), Value::Null, json!(builder.id)] {
        app.patch(&url)
            .json(json!({ "delegate_id": delegate }))
            .acting_as(&ada)
            .await
            .assert_ok();
    }
    let mut sessions = AgentSession::query()
        .order_by(AgentSession::id.asc())
        .get()
        .await
        .expect("sessions");
    assert_eq!(sessions.len(), 2);
    let open = sessions.pop().expect("a session");
    let open_id = open.id;
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id != {open_id}")
        .statement()
        .await
        .expect("an update");
    let mention = format!("[[user:{}]] please add tests", builder.id);

    http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": mention })).await;

    let entries = SessionEntry::query().get().await.expect("entries");
    let continued: Vec<_> = entries.iter().filter(|entry| entry.session_id == open.id).collect();
    assert_eq!(continued.len(), 2);
    let text = continued[1].body["text"].as_str().expect("a prompt");
    assert!(text.starts_with(&mention));
    assert!(text.ends_with("/acme/issue/PAY-1"));
    assert!(continued[1].sent_at.is_none());
    assert_eq!(entries.len(), 3);
}

// GIVEN an agent with an open session
// WHEN the agent is removed from the workspace
// THEN its session closes in the same change as the runner
#[laravel::test]
async fn removing_an_agent_closes_its_open_sessions(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let before = last_sync_id(&acme).await;

    app.delete(format!("/api/workspaces/acme/agents/{}", builder.id))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(session_row(&session).await.status, SessionStatus::Closed);
    assert_eq!(last_sync_id(&acme).await, before + 1);
}

// GIVEN an issue and an agent whose runner is offline
// WHEN a member comments mentioning the agent
// THEN the answer is 409 "Builder is offline." and no comment or session exists
#[laravel::test]
async fn a_mention_of_an_agent_with_an_offline_runner_is_refused(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let before = last_sync_id(&acme).await;

    let response = app
        .post(http::comments_url("acme", &project, &issue))
        .json(json!({ "body": format!("[[user:{}]] please add tests", builder.id) }))
        .acting_as(&ada)
        .await;

    response.assert_status(409);
    assert!(response.text().contains("Builder is offline."));
    assert_eq!(last_sync_id(&acme).await, before);
    assert!(AgentSession::query().get().await.expect("sessions").is_empty());
}

// GIVEN an issue and an online agent with no session on it, and a comment that mentions the agent
// only inside a code span, then one that mentions it in prose
// WHEN each is posted
// THEN the first starts nothing and the second opens a session whose prompt holds the issue link and the comment
#[laravel::test]
async fn a_mention_in_prose_opens_a_session_and_one_in_code_does_not(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    go_online(&acme, &builder).await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let mention = format!("[[user:{}]]", builder.id);

    http::a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &ada,
        json!({ "body": format!("`{mention}`") }),
    )
    .await;
    assert!(AgentSession::query().get().await.expect("sessions").is_empty());
    let body = format!("{mention} please add tests");
    http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": body })).await;

    let sessions = AgentSession::query().get().await.expect("sessions");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].title, "PAY-1: Fix the login");
    let entries = SessionEntry::query().get().await.expect("entries");
    let prompt = entries[0].body["text"].as_str().expect("a prompt");
    assert!(prompt.contains("/acme/issue/PAY-1"));
    assert!(prompt.ends_with(&body));
}

// GIVEN a session of an agent whose runner is offline
// WHEN a member patches its model, and starts a session with an effort
// THEN both are 422 and the model stays unset
#[laravel::test]
async fn model_and_effort_cannot_change_while_the_runner_is_offline(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;

    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hi", "file_ids": [], "agent_id": builder.id, "effort": "low" }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert_eq!(session_row(&session).await.model, None);
}

// GIVEN a session whose runner is offline and whose model and effort are unset
// WHEN a member patches it with null model and null effort
// THEN the answer is 200 and nothing changes, but a patch to a model is still 422
#[laravel::test]
async fn an_offline_patch_that_changes_nothing_is_allowed_and_one_that_changes_is_not(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;

    app.patch(session_target(&session))
        .json(json!({ "model": null, "effort": null }))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
}

// GIVEN a file attached to a session prompt
// WHEN its uploader deletes it
// THEN the answer is 422 on file_id and the file row stays
#[laravel::test]
async fn a_file_attached_to_a_session_cannot_be_deleted(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let file = a_file(&acme, &ada, "text/plain", 10).await;
    start_with_files(&app, &ada, &builder, &[file.id])
        .await
        .assert_status(201);

    app.delete(format!("/api/workspaces/acme/files/{}", file.id))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert!(File::find(file.id).await.expect("a query").is_some());
}

// GIVEN projects in "acme" and "beta"
// WHEN a member starts a session without a project, and with the other workspace's project
// THEN the first is created with no project and the second is 422 on project_id
#[laravel::test]
async fn a_session_project_is_optional_but_must_belong_to_the_workspace(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&ada, "beta").await;
    let foreign = a_project(&app, "beta", &ada, "FOR").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;

    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_created();
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": builder.id, "project_id": foreign["project_id"] }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_id"]);

    assert_eq!(AgentSession::query().count().await.expect("a count"), 1);
    assert!(
        AgentSession::query()
            .first()
            .await
            .expect("a row")
            .expect("a session")
            .project_id
            .is_none()
    );
}

// GIVEN a session in project PAY and one in project WEB
// WHEN a member lists sessions with project=PAY, with project=NOPE and without a filter
// THEN only the PAY session is listed, the unknown key is 404 and both are listed unfiltered
#[laravel::test]
async fn the_session_list_filters_by_project_key(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let pay = a_project(&app, "acme", &ada, "PAY").await;
    let web = a_project(&app, "acme", &ada, "WEB").await;
    for (project, text) in [(&pay, "Pay"), (&web, "Web")] {
        app.post(sessions_url("acme"))
            .json(json!({ "text": text, "file_ids": [], "agent_id": builder.id, "project_id": project["project_id"] }))
            .acting_as(&ada)
            .await
            .assert_created();
    }

    let listed = app
        .get(format!("{}?project=PAY", sessions_url("acme")))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(listed.as_array().expect("a list").len(), 1);
    assert_eq!(listed[0]["title"], "Pay");
    app.get(format!("{}?project=NOPE", sessions_url("acme")))
        .acting_as(&ada)
        .await
        .assert_status(404);
    let all = app.get(sessions_url("acme")).acting_as(&ada).await.assert_ok().json();
    assert_eq!(all.as_array().expect("a list").len(), 2);
}

// GIVEN a session
// WHEN a member starts and prompts with 100,000 characters, and then with 100,001
// THEN 100,000 is accepted and 100,001 is 422 on text, on start and on messages
#[laravel::test]
async fn a_prompt_is_capped_at_100000_characters(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let start_with = |text: String| {
        app.post(sessions_url("acme"))
            .json(json!({ "text": text, "file_ids": [], "agent_id": builder.id }))
            .acting_as(&ada)
    };

    start_with("a".repeat(100_000)).await.assert_created();
    start_with("a".repeat(100_001))
        .await
        .assert_unprocessable()
        .assert_invalid(&["text"]);
    let session = start(&app, &ada, &builder, "Hello").await;

    for (length, accepted) in [(100_000, true), (100_001, false)] {
        let response = app
            .post(format!("{}/messages", session_target(&session)))
            .json(json!({ "text": "a".repeat(length), "file_ids": [] }))
            .acting_as(&ada)
            .await;
        if accepted {
            response.assert_status(202);
        } else {
            response.assert_unprocessable().assert_invalid(&["text"]);
        }
    }
}

// GIVEN a session with model and effort unset
// WHEN a member patches with null values and with an empty body
// THEN both are 200 and no options entry exists
#[laravel::test]
async fn a_patch_that_changes_nothing_writes_no_options_entry(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;

    for body in [json!({ "model": null, "effort": null }), json!({})] {
        app.patch(session_target(&session))
            .json(body)
            .acting_as(&ada)
            .await
            .assert_ok();
    }

    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["entries"].as_array().expect("entries").len(), 1);
}

// GIVEN an open session
// WHEN a member sends a prompt
// THEN the 202 body is the created entry with is_queued true
#[laravel::test]
async fn a_message_answers_with_the_queued_entry(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;

    let entry = app
        .post(format!("{}/messages", session_target(&session)))
        .json(json!({ "text": "More", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_status(202)
        .json();

    assert_eq!(entry["is_queued"], true);
    assert_eq!(entry["text"], "More");
    assert_eq!(entry["kind"], "prompt");
}

// GIVEN a png attached to a session prompt
// WHEN a member claims it as an issue reference, and a reference row is left on it past the sweep window
// THEN the claim is 422 on file_id, and the sweep deletes the row but keeps the file live
#[laravel::test]
async fn a_session_attachment_is_never_claimed_or_swept_as_a_reference(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Pay").await;
    let file = a_file(&acme, &ada, "image/png", 10).await;
    start_with_files(&app, &ada, &builder, &[file.id])
        .await
        .assert_status(201);

    app.post(format!(
        "/api/workspaces/acme/projects/{}/issues/{}/references",
        issue["project_id"].as_str().expect("a project id"),
        issue["issue_id"].as_str().expect("an issue id")
    ))
    .json(json!({ "file_id": file.id }))
    .acting_as(&ada)
    .await
    .assert_unprocessable()
    .assert_invalid(&["file_id"]);

    create!(Reference {
        workspace_id: acme.id,
        file_id: Some(file.id),
        name: "shot.png",
        kind: ReferenceKind::Image,
        added_by: ada.id,
    })
    .await
    .expect("a reference row");
    app.travel(2.days());
    sweep_files().await.expect("a sweep");

    let row = File::find(file.id).await.expect("a query").expect("a file row");
    assert!(row.deleted_at.is_none());
}

fn message_url(session: &Value, entry_id: &str) -> String {
    format!("{}/messages/{entry_id}", session_target(session))
}

async fn set_session_status(session: &Value, status: &str) {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
    db::query!("UPDATE agent_sessions SET status = {status} WHERE id = {session_id}")
        .statement()
        .await
        .expect("a status");
}

async fn close_session(session: &Value) {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id = {session_id}")
        .statement()
        .await
        .expect("a closed session");
}

async fn set_steer(entry_id: &str, steer: &str) {
    let entry_id: Uuid = entry_id.parse().expect("a uuid");
    db::query!("UPDATE session_entries SET steer = {steer} WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a steer mark");
}

async fn mark_taken(entry_id: &str) {
    let entry_id: Uuid = entry_id.parse().expect("a uuid");
    db::query!("UPDATE session_entries SET sent_at = now() WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a sent prompt");
}

async fn entry_row(entry_id: &str) -> Option<SessionEntry> {
    SessionEntry::find(entry_id.parse::<Uuid>().expect("a uuid"))
        .await
        .expect("a query")
}

async fn working_session(app: &Application, ada: &User, acme: &Workspace, builder: &User) -> Value {
    let session = start(app, ada, builder, "A").await;
    go_online(acme, builder).await;
    set_session_status(&session, "running").await;

    session
}

async fn first_entry_id(app: &Application, user: &User, session: &Value) -> String {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    detail["entries"][0]["entry_id"]
        .as_str()
        .expect("an entry id")
        .to_owned()
}

async fn send_message(app: &Application, user: &User, session: &Value, body: Value) -> TestResponse {
    app.post(format!("{}/messages", session_target(session)))
        .json(body)
        .acting_as(user)
        .await
}

async fn queue(app: &Application, user: &User, session: &Value, text: &str) -> Value {
    send_message(app, user, session, json!({ "text": text, "file_ids": [] }))
        .await
        .assert_status(202)
        .json()
}

async fn waiting_order(app: &Application, user: &User, session: &Value) -> Vec<(String, i64)> {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    let mut waiting: Vec<(i64, String, String)> = detail["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .filter(|entry| entry["is_queued"] == true)
        .map(|entry| {
            (
                entry["queue_position"].as_i64().expect("a position"),
                entry["entry_id"].as_str().expect("an id").to_owned(),
                entry["text"].as_str().expect("a text").to_owned(),
            )
        })
        .collect();
    waiting.sort();

    waiting
        .into_iter()
        .map(|(position, _, text)| (text, position))
        .collect()
}

fn order(items: &[(&str, i64)]) -> Vec<(String, i64)> {
    items
        .iter()
        .map(|(text, position)| ((*text).to_owned(), *position))
        .collect()
}

async fn each_message_endpoint(app: &Application, user: &User, session: &Value, entry_id: &str) -> Vec<TestResponse> {
    let url = message_url(session, entry_id);

    vec![
        app.patch(&url)
            .json(json!({ "text": "Changed", "file_ids": [] }))
            .acting_as(user)
            .await,
        app.patch(&url).json(json!({ "position": 0 })).acting_as(user).await,
        app.delete(&url).acting_as(user).await,
        app.post(format!("{url}/steer")).acting_as(user).await,
    ]
}

// GIVEN a running session with an online runner and waiting prompt A at position 0
// WHEN Ada sends "Use staging." with mode steer
// THEN the answer is 202 with steer "requested", position -1 and is_queued true
// AND the waiting prompts read "Use staging." then A
#[laravel::test]
async fn a_steer_send_to_a_working_agent_goes_to_the_front(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;

    let entry = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "Use staging.", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json();

    assert_eq!(entry["steer"], "requested");
    assert_eq!(entry["queue_position"], -1);
    assert_eq!(entry["is_queued"], true);
    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("Use staging.", -1), ("A", 0)])
    );
}

// GIVEN an idle session
// WHEN Ada sends with mode steer
// THEN the answer is 202 with steer null and position 1, behind the first prompt
#[laravel::test]
async fn a_steer_send_to_an_idle_session_queues_as_normal(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    go_online(&acme, &builder).await;

    let entry = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "Next", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json();

    assert_eq!(entry["steer"], Value::Null);
    assert_eq!(entry["queue_position"], 1);
}

// GIVEN a running session whose runner is offline
// WHEN Ada sends with mode steer
// THEN the answer is 202 with steer null and the prompt is last
#[laravel::test]
async fn a_steer_send_to_an_offline_runner_queues_as_normal(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    set_session_status(&session, "running").await;

    let entry = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "Next", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json();

    assert_eq!(entry["steer"], Value::Null);
    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("A", 0), ("Next", 1)])
    );
}

// GIVEN an open session
// WHEN Ada sends with mode "sideways"
// THEN the answer is 422 with an error on mode
#[laravel::test]
async fn an_unknown_send_mode_is_422(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;

    send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "Next", "file_ids": [], "mode": "sideways" }),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["mode"]);
}

// GIVEN two prompts waiting at positions 0 and 1
// WHEN Ada sends with no mode
// THEN the answer is 202 with position 2
#[laravel::test]
async fn a_prompt_with_no_mode_goes_to_the_end_of_the_queue(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    queue(&app, &ada, &session, "B").await;

    let entry = queue(&app, &ada, &session, "C").await;

    assert_eq!(entry["queue_position"], 2);
    assert_eq!(entry["steer"], Value::Null);
}

// GIVEN a running session with an online runner and waiting A at 0 and B at 1, B written by Ada
// WHEN Ben steers B now
// THEN the answer is 200 with steer "requested" and position -1
#[laravel::test]
async fn any_member_can_steer_a_waiting_message_now(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = queue(&app, &ada, &session, "B").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let entry = app
        .post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ben)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], "requested");
    assert_eq!(entry["queue_position"], -1);
    assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("B", -1), ("A", 0)]));
}

// GIVEN an idle session with waiting A at 0 and B at 1
// WHEN Ben steers B now
// THEN the answer is 200 with B at position -1 and steer null
#[laravel::test]
async fn steering_now_in_an_idle_session_only_moves_to_the_front(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    go_online(&acme, &builder).await;
    let entry_id = queue(&app, &ada, &session, "B").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let entry = app
        .post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], Value::Null);
    assert_eq!(entry["queue_position"], -1);
}

// GIVEN a running session with an online runner and waiting B whose steer is already "requested"
// WHEN Ada steers B now
// THEN the answer is 200 and nothing changes, not even the workspace's sync id
#[laravel::test]
async fn steering_a_steered_message_again_changes_nothing(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let steered = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "B", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json();
    let before = last_sync_id(&acme).await;

    let entry = app
        .post(format!(
            "{}/steer",
            message_url(&session, steered["entry_id"].as_str().expect("an id"))
        ))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], "requested");
    assert_eq!(entry["queue_position"], -1);
    assert_eq!(last_sync_id(&acme).await, before);
}

// GIVEN a prompt the agent already took
// WHEN Ada steers it now, edits it, moves it and removes it
// THEN each answer is 409 "The agent already took this message."
#[laravel::test]
async fn every_action_on_a_taken_message_is_409(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    mark_taken(&entry_id).await;

    for response in each_message_endpoint(&app, &ada, &session, &entry_id).await {
        response.assert_status(409);
        assert!(response.text().contains("The agent already took this message."));
    }
    assert!(entry_row(&entry_id).await.is_some());
}

// GIVEN Ben wrote A with file f1, and f2 is Ada's unattached upload
// WHEN Ada edits A with the text "Fixed text" and the files f1 then f2
// THEN the answer is 200 with that text, f1 then f2 as attachments and Ada as the author
// AND f2 belongs to A
#[laravel::test]
async fn an_edit_by_another_member_keeps_the_files_and_makes_the_editor_the_author(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ben, "text/plain", 10).await;
    let f2 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ben, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Fixed text", "file_ids": [f1.id, f2.id] }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["text"], "Fixed text");
    assert_eq!(entry["attachments"][0]["file_id"], json!(f1.id));
    assert_eq!(entry["attachments"][1]["file_id"], json!(f2.id));
    assert_eq!(entry["attachments"].as_array().expect("attachments").len(), 2);
    assert_eq!(entry["author"]["user_id"], json!(ada.id));
    assert_eq!(
        File::find_or_fail(f2.id).await.expect("a file").session_entry_id,
        Some(entry_id.parse().expect("a uuid"))
    );
}

// GIVEN A has file f1
// WHEN Ada edits A with the text "Only text" and no files
// THEN the answer is 200 with no attachments and f1 belongs to no entry
#[laravel::test]
async fn an_edit_without_files_detaches_them(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ada, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Only text", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["attachments"], json!([]));
    assert_eq!(File::find_or_fail(f1.id).await.expect("a file").session_entry_id, None);
}

// GIVEN A whose steer is "refused"
// WHEN Ada edits its text
// THEN the answer is 200 and steer is null
#[laravel::test]
async fn an_edit_clears_a_refused_steer(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    set_steer(&entry_id, "refused").await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Better", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["text"], "Better");
    assert_eq!(entry["steer"], Value::Null);
}

// GIVEN a running session with an online runner and a prompt whose steer is "requested"
// WHEN Ada edits, moves and removes it
// THEN each answer is 409 "This message is being steered." and the prompt is unchanged
#[laravel::test]
async fn a_message_being_steered_cannot_be_changed(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    set_steer(&entry_id, "requested").await;

    for response in each_message_endpoint(&app, &ada, &session, &entry_id)
        .await
        .into_iter()
        .take(3)
    {
        response.assert_status(409);
        assert!(response.text().contains("This message is being steered."));
    }

    let row = entry_row(&entry_id).await.expect("the prompt");
    assert_eq!(row.body["text"], "A");
    assert_eq!(row.steer, Some(SteerState::Requested));
}

// GIVEN a running session whose runner is offline and a prompt whose steer is "requested"
// WHEN Ada edits it
// THEN the answer is 200 and steer is null
#[laravel::test]
async fn a_requested_steer_that_is_no_longer_in_flight_lets_the_edit_through(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    set_session_status(&session, "running").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    set_steer(&entry_id, "requested").await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Changed", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], Value::Null);
}

// GIVEN a waiting prompt
// WHEN Ada edits it with the text "   "
// THEN the answer is 422 "The text field is required." on text, as for a send
#[laravel::test]
async fn an_edit_cannot_be_blank(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let response = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "   ", "file_ids": [] }))
        .acting_as(&ada)
        .await;

    response.assert_unprocessable().assert_invalid(&["text"]);
    assert!(response.text().contains("The text field is required."));
}

// GIVEN waiting A, B and C
// WHEN Ada moves C to position 0
// THEN the answer is 200 and the waiting prompts read C, A, B at positions 0, 1, 2
#[laravel::test]
async fn a_move_renumbers_the_waiting_prompts(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    queue(&app, &ada, &session, "B").await;
    let entry_id = queue(&app, &ada, &session, "C").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    app.patch(message_url(&session, &entry_id))
        .json(json!({ "position": 0 }))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("C", 0), ("A", 1), ("B", 2)])
    );
}

// GIVEN waiting A and B
// WHEN Ada moves A to position 99
// THEN the answer is 200 and the waiting prompts read B, A
#[laravel::test]
async fn a_move_past_the_end_goes_last(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    queue(&app, &ada, &session, "B").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    app.patch(message_url(&session, &entry_id))
        .json(json!({ "position": 99 }))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("B", 0), ("A", 1)]));
}

// GIVEN A has file f1
// WHEN Ada removes A
// THEN the answer is 204, A is gone, f1 belongs to no entry and the workspace's sync id moved
#[laravel::test]
async fn removing_a_waiting_message_deletes_it_and_frees_its_files(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ada, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;
    let before = last_sync_id(&acme).await;

    app.delete(message_url(&session, &entry_id))
        .acting_as(&ada)
        .await
        .assert_no_content();

    assert!(entry_row(&entry_id).await.is_none());
    assert_eq!(File::find_or_fail(f1.id).await.expect("a file").session_entry_id, None);
    assert_eq!(last_sync_id(&acme).await, before + 1);
}

// GIVEN waiting prompt A in workspace "acme" and a second session of "acme"
// WHEN Eve, a member of another workspace, calls each message endpoint on A
// AND Ada calls each with A's id under the second session
// THEN every answer is 404
// AND Ada's own edit of A under its own session is 200
#[laravel::test]
async fn message_endpoints_are_scoped_to_the_workspace_and_session(app: Application) {
    let ada = a_user("ada@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&eve, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let other = start(&app, &ada, &builder, "Elsewhere").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    for response in each_message_endpoint(&app, &eve, &session, &entry_id).await {
        response.assert_status(404);
    }
    for response in each_message_endpoint(&app, &ada, &other, &entry_id).await {
        response.assert_status(404);
    }
    assert!(entry_row(&entry_id).await.is_some());
    app.patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Still here", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok();
}

// GIVEN a closed session with a waiting prompt
// WHEN Ada steers, edits, moves and removes it
// THEN each answer is 409
#[laravel::test]
async fn message_endpoints_refuse_a_closed_session(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    close_session(&session).await;

    for response in each_message_endpoint(&app, &ada, &session, &entry_id).await {
        response.assert_status(409);
    }
}

// GIVEN A has file f1
// WHEN Ada edits only the text
// THEN f1 is still attached
#[laravel::test]
async fn a_text_only_edit_keeps_the_files(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ada, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Only text" }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["text"], "Only text");
    assert_eq!(entry["attachments"][0]["file_id"], json!(f1.id));
    assert_eq!(
        File::find_or_fail(f1.id).await.expect("a file").session_entry_id,
        Some(entry_id.parse().expect("a uuid"))
    );
}

// GIVEN Ben wrote A and B is waiting behind it
// WHEN Ada moves A to the end
// THEN A keeps its text and Ben as the author
#[laravel::test]
async fn a_move_keeps_the_text_and_the_author(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ben, &builder, "A").await;
    queue(&app, &ben, &session, "B").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "position": 1 }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["text"], "A");
    assert_eq!(entry["author"]["user_id"], json!(ben.id));
    assert_eq!(entry["queue_position"], 1);
}

// GIVEN Ben's waiting A, a file on another entry, Ben's unattached upload and a file of another workspace
// WHEN Ada edits A to attach each of them
// THEN every answer is 422 on file_ids and A keeps its files
#[laravel::test]
async fn an_edit_cannot_attach_files_it_does_not_own(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let globex = a_workspace(&eve, "globex").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let on_other_entry = a_file(&acme, &ada, "text/plain", 10).await;
    start_with_files(&app, &ada, &builder, &[on_other_entry.id])
        .await
        .assert_created();
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    let bens_upload = a_file(&acme, &ben, "text/plain", 10).await;
    let elsewhere = a_file(&globex, &eve, "text/plain", 10).await;

    for file in [&on_other_entry, &bens_upload, &elsewhere] {
        app.patch(message_url(&session, &entry_id))
            .json(json!({ "text": "Changed", "file_ids": [file.id] }))
            .acting_as(&ada)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
    }

    assert_eq!(entry_row(&entry_id).await.expect("the prompt").body["text"], "A");
}

// GIVEN a waiting prompt
// WHEN Ada moves it to position -1, and sends a patch with no change at all
// THEN both answers are 422
#[laravel::test]
async fn a_negative_position_and_an_empty_patch_are_422(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    app.patch(message_url(&session, &entry_id))
        .json(json!({ "position": -1 }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    app.patch(message_url(&session, &entry_id))
        .json(json!({}))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
}

// GIVEN waiting A and B, where B's steer is "refused"
// WHEN Ada moves B to the front
// THEN B keeps the "refused" mark
#[laravel::test]
async fn a_move_keeps_a_refused_steer(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = queue(&app, &ada, &session, "B").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();
    set_steer(&entry_id, "refused").await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "position": 0 }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], "refused");
    assert_eq!(entry["queue_position"], 0);
}

// GIVEN a running session with an online runner and waiting A
// WHEN Ada sends steers S1 and S2, queues C and then steers C now
// THEN the waiting prompts read S1, S2, C, A so the steers go out in the order they were sent
#[laravel::test]
async fn steers_keep_the_order_they_were_sent_in(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    for text in ["S1", "S2"] {
        send_message(
            &app,
            &ada,
            &session,
            json!({ "text": text, "file_ids": [], "mode": "steer" }),
        )
        .await
        .assert_status(202);
    }
    let entry_id = queue(&app, &ada, &session, "C").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    app.post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("S1", -1), ("S2", 0), ("C", 1), ("A", 2)])
    );
}

// GIVEN an idle session whose only waiting prompt A is at the front
// WHEN Ada steers A now
// THEN the answer is 200 and the workspace's sync id does not move
#[laravel::test]
async fn steering_the_front_message_again_writes_nothing(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    let before = last_sync_id(&acme).await;

    app.post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(last_sync_id(&acme).await, before);
}

async fn stop(app: &Application, user: &User, session: &Value) -> TestResponse {
    app.post(format!("{}/stop", session_target(session)))
        .acting_as(user)
        .await
}

async fn release(app: &Application, user: &User, session: &Value) -> TestResponse {
    app.post(format!("{}/release", session_target(session)))
        .acting_as(user)
        .await
}

async fn stop_entry(session: &Value) -> SessionEntry {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");

    SessionEntry::first_where(SessionEntry::session_id.eq(session_id) & SessionEntry::kind.eq(SessionEntryKind::Stop))
        .await
        .expect("a query")
        .expect("a stop entry")
}

async fn held_session(app: &Application, ada: &User, acme: &Workspace, builder: &User, is_settled: bool) -> Value {
    let session = working_session(app, ada, acme, builder).await;
    queue(app, ada, &session, "B").await;
    stop(app, ada, &session).await.assert_status(204);
    if is_settled {
        let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
        set_session_status(&session, "idle").await;
        db::query!(
            "UPDATE session_entries SET body = body || jsonb_build_object('is_pending', false) WHERE session_id = {session_id} AND kind = 'stop'"
        )
        .statement()
        .await
        .expect("a settled stop");
    }

    session
}

fn stop_flags(holds_queue: bool, is_pending: bool) -> Value {
    json!({ "holds_queue": holds_queue, "is_pending": is_pending })
}

// GIVEN a running session with an online runner, and waiting B marked as a steer that is not sent yet
// WHEN Ada stops it
// THEN the answer is 204 and one stop entry by Ada has a sent time and both flags true
// AND B is still waiting with no steer mark
#[laravel::test]
async fn a_stop_holds_the_queue_and_clears_unsent_steers(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "B", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json()["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    stop(&app, &ada, &session).await.assert_status(204);

    let entry = stop_entry(&session).await;
    assert_eq!(entry.body, stop_flags(true, true));
    assert_eq!(entry.author_id, Some(ada.id));
    assert!(entry.sent_at.is_some());
    let waiting = entry_row(&entry_id).await.expect("B");
    assert!(waiting.sent_at.is_none() && waiting.steer.is_none());
}

// GIVEN an idle session, an error session, a running session that is stopped once, and a closed session
// WHEN Ada stops each, and releases the closed one
// THEN the idle and error ones are 409 "The session is not running."
// AND the second stop is 409 "The session is already stopping."
// AND both calls on the closed session are 409
#[laravel::test]
async fn a_stop_needs_a_running_session_that_is_not_stopping(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let idle = start(&app, &ada, &builder, "A").await;
    let failed = start(&app, &ada, &builder, "A").await;
    set_session_status(&failed, "error").await;
    let running = working_session(&app, &ada, &acme, &builder).await;
    let closed = start(&app, &ada, &builder, "A").await;
    close_session(&closed).await;

    for session in [&idle, &failed] {
        let response = stop(&app, &ada, session).await;
        response.assert_status(409);
        assert!(response.text().contains("The session is not running."));
    }
    stop(&app, &ada, &running).await.assert_status(204);
    let response = stop(&app, &ada, &running).await;
    response.assert_status(409);
    assert!(response.text().contains("The session is already stopping."));
    stop(&app, &ada, &closed).await.assert_status(409);
    release(&app, &ada, &closed).await.assert_status(409);
}

// GIVEN a running session of acme
// WHEN Eve, a member of globex only, stops and releases it, by acme's slug and by her own
// THEN every answer is 404 and the session has no stop entry
// AND Ada's own stop of it is 204
#[laravel::test]
async fn stop_and_release_are_scoped_to_the_workspace(app: Application) {
    let ada = a_user("ada@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&eve, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let session_id = session["session_id"].as_str().expect("an id");

    for action in ["stop", "release"] {
        post_is_not_found(&app, &eve, &format!("{}/{action}", session_target(&session))).await;
        post_is_not_found(&app, &eve, &format!("{}/{session_id}/{action}", sessions_url("globex"))).await;
    }

    let entries = SessionEntry::query().get().await.expect("entries");
    assert!(entries.iter().all(|entry| entry.kind != SessionEntryKind::Stop));
    stop(&app, &ada, &session).await.assert_status(204);
}

async fn post_is_not_found(app: &Application, user: &User, url: &str) {
    app.post(url).acting_as(user).await.assert_status(404);
}

// GIVEN a running session whose runner is offline
// WHEN Ada stops it
// THEN the answer is 204 and the session reads idle at once
// AND the timeline holds the prompt and one stop entry with both flags true, and no error entry
#[laravel::test]
async fn an_offline_stop_idles_the_session_at_once(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    set_session_status(&session, "running").await;

    stop(&app, &ada, &session).await.assert_status(204);

    assert_eq!(session_row(&session).await.status, SessionStatus::Idle);
    assert_eq!(stop_entry(&session).await.body, stop_flags(true, true));
    let kinds: Vec<_> = SessionEntry::query()
        .order_by(SessionEntry::id.asc())
        .pluck(SessionEntry::kind)
        .await
        .expect("kinds");
    assert_eq!(kinds, [SessionEntryKind::Prompt, SessionEntryKind::Stop]);
}

// GIVEN a held session that has gone idle, and a held session whose stop is still pending
// WHEN Ada sends "C" in queue mode to the first, and "C" then "D" in steer mode to the second
// THEN both hold flags turn false and the second stop stays pending
// AND every new message waits with no steer mark behind A and B
#[laravel::test]
async fn a_new_message_releases_the_hold_and_only_queues(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let settled = held_session(&app, &ada, &acme, &builder, true).await;
    let pending = held_session(&app, &ada, &acme, &builder, false).await;

    queue(&app, &ada, &settled, "C").await;
    for text in ["C", "D"] {
        let steer = json!({ "text": text, "file_ids": [], "mode": "steer" });
        let sent = send_message(&app, &ada, &pending, steer).await;
        assert_eq!(sent.assert_status(202).json()["steer"], Value::Null);
    }

    assert_eq!(stop_entry(&settled).await.body, stop_flags(false, false));
    assert_eq!(stop_entry(&pending).await.body, stop_flags(false, true));
    assert_eq!(
        waiting_order(&app, &ada, &settled).await,
        order(&[("A", 0), ("B", 1), ("C", 2)])
    );
    assert_eq!(
        waiting_order(&app, &ada, &pending).await,
        order(&[("A", 0), ("B", 1), ("C", 2), ("D", 3)])
    );
}

// GIVEN a held session that has gone idle, and a held session whose stop is still pending, each with waiting A and B
// WHEN Ben steers B now in each
// THEN B is first with no steer mark in both, and both holds are released
// AND steering A now afterwards still leaves no steer mark
#[laravel::test]
async fn steering_now_releases_the_hold_without_a_steer(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;

    for is_settled in [true, false] {
        let session = held_session(&app, &ada, &acme, &builder, is_settled).await;
        let waiting = waiting_order(&app, &ada, &session).await;
        assert_eq!(waiting, order(&[("A", 0), ("B", 1)]));
        let entry_id = entry_id_by_text(&app, &ada, &session, "B").await;

        let entry = app
            .post(format!("{}/steer", message_url(&session, &entry_id)))
            .acting_as(&ada)
            .await
            .assert_ok()
            .json();

        assert_eq!(entry["steer"], Value::Null);
        assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("B", -1), ("A", 0)]));
        assert_eq!(stop_entry(&session).await.body["holds_queue"], false);
        let entry_id = entry_id_by_text(&app, &ada, &session, "A").await;
        let url = format!("{}/steer", message_url(&session, &entry_id));
        let again = app.post(url).acting_as(&ada).await;
        assert_eq!(again.assert_ok().json()["steer"], Value::Null);
    }
}

async fn entry_id_by_text(app: &Application, user: &User, session: &Value, text: &str) -> String {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    detail["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .find(|entry| entry["text"] == text)
        .and_then(|entry| entry["entry_id"].as_str())
        .expect("an entry id")
        .to_owned()
}

// GIVEN a held session with waiting A and B
// WHEN Ada edits A, moves B to the front and removes A
// THEN the stop entry still holds the queue
#[laravel::test]
async fn editing_moving_or_removing_a_message_keeps_the_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = held_session(&app, &ada, &acme, &builder, true).await;
    let (first, second) = (
        entry_id_by_text(&app, &ada, &session, "A").await,
        entry_id_by_text(&app, &ada, &session, "B").await,
    );

    app.patch(message_url(&session, &first))
        .json(json!({ "text": "A2", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.patch(message_url(&session, &second))
        .json(json!({ "position": 0 }))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.delete(message_url(&session, &first))
        .acting_as(&ada)
        .await
        .assert_status(204);

    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
}

// GIVEN a held session, and a session that is not held
// WHEN Ada releases each
// THEN both answers are 204 and the held one stops holding
// AND releasing the second time changes nothing, not even the workspace's sync id
#[laravel::test]
async fn releasing_a_held_queue_clears_the_hold_and_a_second_release_does_nothing(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let held = held_session(&app, &ada, &acme, &builder, true).await;
    let plain = start(&app, &ada, &builder, "A").await;

    release(&app, &ada, &held).await.assert_status(204);
    let before = last_sync_id(&acme).await;
    release(&app, &ada, &held).await.assert_status(204);
    release(&app, &ada, &plain).await.assert_status(204);

    assert_eq!(stop_entry(&held).await.body, stop_flags(false, false));
    assert_eq!(last_sync_id(&acme).await, before);
}

// GIVEN a held session on an issue, started by delegating the issue to an agent
// WHEN the agent comments mentioning itself, and then Ada comments mentioning the agent
// THEN the agent's comment changes nothing and the session still holds
// AND Ada's comment releases the hold and waits as a prompt
#[laravel::test]
async fn only_a_members_mention_releases_the_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    go_online(&acme, &builder).await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "delegate_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session_id = AgentSession::query().get().await.expect("sessions")[0].id;
    let session = json!({ "session_id": session_id });
    set_session_status(&session, "running").await;
    stop(&app, &ada, &session).await.assert_status(204);
    let mention = json!({ "body": format!("[[user:{}]] please add tests", builder.id) });

    http::a_comment(&app, "acme", &project, &issue, &builder, mention.clone()).await;
    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
    assert_eq!(waiting_order(&app, &ada, &session).await.len(), 1);
    http::a_comment(&app, "acme", &project, &issue, &ada, mention).await;

    assert_eq!(stop_entry(&session).await.body["holds_queue"], false);
    assert_eq!(waiting_order(&app, &ada, &session).await.len(), 2);
}

// GIVEN a held session
// WHEN its agent sends a message through the API
// THEN the message waits and the session still holds
#[laravel::test]
async fn a_message_from_an_agent_keeps_the_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = held_session(&app, &ada, &acme, &builder, true).await;

    queue(&app, &builder, &session, "C").await;

    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("A", 0), ("B", 1), ("C", 2)])
    );
}

// GIVEN a held session with waiting A and B
// WHEN its agent releases the queue, and steers B now
// THEN both answers are 403 and the session still holds
// AND the waiting messages stay in order
#[laravel::test]
async fn an_agent_cannot_lift_a_members_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = held_session(&app, &ada, &acme, &builder, true).await;
    let entry_id = entry_id_by_text(&app, &ada, &session, "B").await;

    release(&app, &builder, &session).await.assert_status(403);
    app.post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&builder)
        .await
        .assert_status(403);

    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
    assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("A", 0), ("B", 1)]));
}
