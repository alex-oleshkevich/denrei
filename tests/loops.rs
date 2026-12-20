#[expect(dead_code, reason = "the shared race fixtures have helpers other test files use")]
mod common;

#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use std::time::Duration;

use app::actions::connections::{SECRET_LENGTH, TokenKind, format_token, hash_secret};
use app::actions::loops::{run_due_loops, run_loop};
use app::actions::oauth::RUNNER_CLIENT_ID;
use app::models::{
    AgentSession, Connection, Hue, Loop, Project, Runner, SessionEntry, SessionStatus, User, UserKind, Workspace,
};
use common::{CommittedRow, committing};
use laravel::db;
use laravel::model::{create, update};
use laravel::str::{Uuid, random};
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

const DAILY_NINE: &str = "FREQ=DAILY;BYHOUR=9;BYMINUTE=0";
const INSTRUCTIONS: &str = "Check the build";
const STARTS_ON: &str = "2027-01-04";
const DUE: &str = "2027-01-04T09:00:00Z";
const TICK: &str = "2027-01-04T09:00:30Z";
const NEXT: &str = "2027-01-05T09:00:00Z";
const CLAIM_TIMEOUT: Duration = Duration::from_secs(10);

fn loops_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/loops")
}

fn loop_url(slug: &str, loop_id: Uuid) -> String {
    format!("/api/workspaces/{slug}/loops/{loop_id}")
}

fn at(text: &str) -> Timestamp {
    text.parse().expect("a timestamp")
}

async fn an_agent(workspace: &Workspace) -> User {
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(workspace, &agent, "member").await;

    agent
}

async fn an_agent_with_runner(workspace: &Workspace) -> User {
    let agent = an_agent(workspace).await;
    create!(Runner {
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

async fn a_loop(workspace: &Workspace, owner: &User, agent: Option<&User>) -> Loop {
    create!(Loop {
        workspace_id: workspace.id,
        owner_id: owner.id,
        agent_id: agent.map(|agent| agent.id),
        title: "Nightly",
        instructions: INSTRUCTIONS,
        recurrence: DAILY_NINE,
        starts_on: STARTS_ON.parse::<Date>().expect("a date"),
    })
    .await
    .expect("a loop")
}

async fn a_due_loop(workspace: &Workspace, owner: &User, agent: &User, recurrence: &str) -> Loop {
    create!(Loop {
        workspace_id: workspace.id,
        owner_id: owner.id,
        agent_id: agent.id,
        title: "Nightly",
        instructions: INSTRUCTIONS,
        recurrence,
        starts_on: STARTS_ON.parse::<Date>().expect("a date"),
        enabled: true,
        next_run_at: at(DUE),
    })
    .await
    .expect("a loop")
}

async fn reload(loop_id: Uuid) -> Loop {
    Loop::find_or_fail(loop_id).await.expect("a loop")
}

async fn runs_of(loop_id: Uuid) -> Vec<AgentSession> {
    AgentSession::query()
        .filter(AgentSession::loop_id.eq(loop_id))
        .get()
        .await
        .expect("sessions")
}

// Loop routes are scoped to the current workspace.
// GIVEN Ada's workspace "acme" and a loop in Bob's workspace "beta"
// WHEN Ada lists loops in both workspaces or uses the beta loop id under acme
// THEN acme's list is empty, the beta list and every foreign-id request return 404,
// AND the foreign loop remains unchanged.
#[laravel::test]
async fn loop_routes_are_scoped_to_the_workspace(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    a_workspace(&ada, "acme").await;
    let beta = a_workspace(&bob, "beta").await;
    let foreign = a_loop(&beta, &bob, None).await;

    let listed = app.get(loops_url("acme")).acting_as(&ada).await.assert_ok().json();
    assert_eq!(listed, json!([]));
    app.get(loops_url("beta")).acting_as(&ada).await.assert_not_found();

    let target = loop_url("acme", foreign.id);
    app.get(&target).acting_as(&ada).await.assert_not_found();
    app.patch(&target)
        .json(json!({ "title": "Mine" }))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.delete(&target).acting_as(&ada).await.assert_not_found();
    for action in ["duplicate", "runs"] {
        app.post(format!("{target}/{action}"))
            .acting_as(&ada)
            .await
            .assert_not_found();
    }
    assert_eq!(reload(foreign.id).await.title, "Nightly");
}

// Loop writes require a human with permission.
// GIVEN Dan's loop, the workspace owner Ada, an admin, a plain member and an agent token
// WHEN they attempt writes
// THEN Dan, Ada and the admin can update the loop, and the member and agent get 403.
#[laravel::test]
async fn only_the_owner_or_a_workspace_manager_can_change_a_loop(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let (cara, dan) = (a_user("cara@example.com").await, a_user("dan@example.com").await);
    let acme = a_workspace(&ada, "acme").await;
    for (user, role) in [(&bob, "member"), (&cara, "admin"), (&dan, "member")] {
        join(&acme, user, role).await;
    }
    let agent = an_agent(&acme).await;
    let nightly = a_loop(&acme, &dan, Some(&agent)).await;
    let target = loop_url("acme", nightly.id);

    app.get(&target).acting_as(&bob).await.assert_ok();
    app.patch(&target)
        .json(json!({ "title": "Mine" }))
        .acting_as(&bob)
        .await
        .assert_forbidden();

    let secret = random(SECRET_LENGTH);
    let connection = create!(Connection {
        workspace_id: acme.id,
        user_id: agent.id,
        client_id: RUNNER_CLIENT_ID,
        scope: "write",
        granted_by: ada.id,
        secret_hash: hash_secret("refresh"),
        access_token_hash: hash_secret(&secret),
        access_expires_at: laravel::now().plus(1.hours()).timestamp(),
    })
    .await
    .expect("an agent connection");
    let token = format_token(TokenKind::Access, connection.id, &secret);

    app.post(loops_url("acme"))
        .json(json!({}))
        .token(&token)
        .await
        .assert_forbidden();
    app.patch(&target)
        .json(json!({ "title": "Mine" }))
        .token(&token)
        .await
        .assert_forbidden();
    assert_eq!(reload(nightly.id).await.title, "Nightly");

    for (editor, title) in [(&dan, "Daily"), (&cara, "Weekly"), (&ada, "Monthly")] {
        let changed = app
            .patch(&target)
            .json(json!({ "title": title }))
            .acting_as(editor)
            .await
            .assert_ok()
            .json();

        assert_eq!(changed["title"], title);
    }

    let owner_change = json!({ "owner_id": bob.id });
    for response in [
        app.post(loops_url("acme"))
            .json(owner_change.clone())
            .acting_as(&dan)
            .await,
        app.patch(&target).json(owner_change.clone()).acting_as(&dan).await,
    ] {
        response
            .assert_unprocessable()
            .assert_invalid(&["owner_id"])
            .assert_json_path(
                "errors.owner_id.0",
                "Only a workspace owner or admin can give a loop to someone else.",
            );
    }
    app.post(loops_url("acme"))
        .json(owner_change)
        .acting_as(&cara)
        .await
        .assert_created()
        .assert_json_path("owner.user_id", bob.id.to_string());
}

// List and detail expose different fields.
// GIVEN a loop with instructions "Check the build"
// WHEN a member loads the list and the detail
// THEN the list contains its id and omits instructions, and the detail includes them.
#[laravel::test]
async fn the_loop_list_omits_instructions_but_the_detail_includes_them(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let nightly = a_loop(&acme, &ada, None).await;
    app.post(loops_url("acme"))
        .json(json!({ "title": "Empty", "instructions": "   " }))
        .acting_as(&ada)
        .await
        .assert_created()
        .assert_json_path("has_instructions", false);

    let listed = app.get(loops_url("acme")).acting_as(&ada).await.assert_ok().json();
    let detail = app
        .get(loop_url("acme", nightly.id))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(listed[0]["has_instructions"], false);
    assert_eq!(listed[1]["loop_id"], json!(nightly.id));
    assert!(listed[1].get("instructions").is_none());
    assert_eq!(listed[1]["has_instructions"], true);
    assert_eq!(detail["loop_id"], json!(nightly.id));
    assert_eq!(detail["instructions"], INSTRUCTIONS);
    assert_eq!(detail["has_instructions"], true);
}

#[laravel::test]
async fn creating_a_loop_applies_defaults_or_validates_the_complete_request(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    let agent = an_agent(&acme).await;
    let project = create!(Project {
        workspace_id: acme.id,
        key: "OPS",
        name: "Operations",
        hue: Hue::Blue,
    })
    .await
    .expect("a project");
    app.travel_to(at("2027-01-03T08:00:00Z"));

    let recurrence = "FREQ=WEEKLY;BYDAY=MO;BYHOUR=10;BYMINUTE=30";
    let cases = [
        (
            json!({}),
            Ok(json!({
                "title": "Untitled loop", "description": null, "instructions": "",
                "agent": null, "project": null, "owner": { "user_id": ada.id },
                "recurrence": DAILY_NINE, "starts_on": "2027-01-03", "enabled": false, "next_run_at": null
            })),
        ),
        (
            json!({
                "title": "Build check", "description": "Check the Monday build", "instructions": INSTRUCTIONS,
                "agent_id": agent.id, "project_id": project.id, "owner_id": bob.id,
                "recurrence": recurrence, "starts_on": STARTS_ON, "enabled": true
            }),
            Ok(json!({
                "title": "Build check", "description": "Check the Monday build", "instructions": INSTRUCTIONS,
                "agent": { "user_id": agent.id }, "project": { "project_id": project.id }, "owner": { "user_id": bob.id },
                "recurrence": recurrence, "starts_on": STARTS_ON, "enabled": true,
                "next_run_at": at("2027-01-04T10:30:00Z")
            })),
        ),
        (
            json!({ "enabled": true, "instructions": INSTRUCTIONS }),
            Err("agent_id"),
        ),
        (json!({ "title": "Build\u{202e} check" }), Err("title")),
    ];

    for (body, expected) in cases {
        let response = app.post(loops_url("acme")).json(body).acting_as(&ada).await;
        match expected {
            Ok(fields) => {
                response.assert_created().assert_json(fields);
            }
            Err(field) => {
                response.assert_unprocessable().assert_invalid(&[field]);
            }
        }
    }

    app.assert_database_count("loops", 2).await;
}

// A loop cannot turn on until it can run.
// GIVEN a complete draft
// WHEN its owner tries to turn it on with no agent or with blank instructions
// THEN each reply is 422 on the missing field, and the draft stays off.
#[laravel::test]
async fn a_loop_needs_an_agent_and_instructions_to_turn_on(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent(&acme).await;
    let nightly = a_loop(&acme, &ada, Some(&agent)).await;
    app.travel_to(at(TICK));

    for (field, value) in [("agent_id", Value::Null), ("instructions", json!("   "))] {
        app.patch(loop_url("acme", nightly.id))
            .json(json!({ "enabled": true, field: value }))
            .acting_as(&ada)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    assert!(!reload(nightly.id).await.enabled);
}

// Due loops run and either advance or turn off.
// GIVEN two daily loops due at 09:00 UTC on Jan 4, one with COUNT=1
// WHEN the scheduler ticks at 09:00:30
// THEN each loop opens one session tagged with its id and queues its instructions,
// AND the daily loop advances to Jan 5 while the COUNT=1 loop turns off.
#[laravel::test]
async fn a_due_loop_runs_then_advances_or_turns_off(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme).await;
    let daily = a_due_loop(&acme, &ada, &agent, DAILY_NINE).await;
    let once = a_due_loop(&acme, &ada, &agent, "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=1").await;
    app.travel_to(at(TICK));

    run_due_loops().await.expect("a scheduler tick");

    for (loop_id, next) in [(daily.id, Some(at(NEXT))), (once.id, None)] {
        let runs = runs_of(loop_id).await;
        let [session] = runs.as_slice() else {
            panic!("expected one session for loop {loop_id}");
        };
        assert_eq!(session.started_by_id, ada.id);
        let prompt = SessionEntry::first_where(SessionEntry::session_id.eq(session.id))
            .await
            .expect("a query")
            .expect("a prompt");
        assert_eq!(prompt.body["text"], INSTRUCTIONS);

        let updated = reload(loop_id).await;
        assert_eq!(updated.next_run_at, next);
        assert_eq!(updated.enabled, next.is_some());
    }
}

// A due loop skips its tick while a run is in flight.
// GIVEN a due loop whose earlier run holds a prompt the runner has yet to receive
// WHEN its owner tries Run now again and the scheduler ticks
// THEN Run now returns 409 and no session opens,
// AND the scheduler advances the next run to Jan 5 at 09:00 UTC,
// AND once that session closes with its prompt unsent, Run now starts a new run.
#[laravel::test]
async fn a_due_loop_in_flight_skips_its_tick(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme).await;
    let nightly = a_due_loop(&acme, &ada, &agent, DAILY_NINE).await;
    let runs_url = format!("{}/runs", loop_url("acme", nightly.id));
    app.travel_to(at(TICK));
    app.post(&runs_url).acting_as(&ada).await.assert_created();

    app.post(&runs_url).acting_as(&ada).await.assert_conflict();
    run_due_loops().await.expect("a scheduler tick");

    assert_eq!(runs_of(nightly.id).await.len(), 1);
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at(NEXT)));

    let mut run = runs_of(nightly.id).await.remove(0);
    let (status, closed_at) = (SessionStatus::Closed, Some(at(TICK)));
    update!(run { status, closed_at }).await.expect("closed");
    app.post(&runs_url).acting_as(&ada).await.assert_created();
}

// Concurrent scheduled and manual runs open only one session.
// GIVEN two scheduler ticks and two manual runs waiting on the same workspace
// WHEN the workspace lock is released
// THEN only one session opens for the due loop.
#[laravel::test]
async fn concurrent_ticks_and_manual_runs_only_open_one_session(_app: Application) {
    let (observer, url) = committing().await;
    // Both scheduler ticks must see the fixture and commit independently.
    let scheduler = app::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_env("DATABASE_URL", &url)
        .create();
    scheduler.travel_to(at(TICK));

    let exercise = Box::pin(async {
        let owner = a_user("scheduler@example.com").await;
        let _owner = CommittedRow::new(owner.id, "users", &url);
        let workspace = a_workspace(&owner, "scheduler").await;
        let workspace_id = workspace.id;
        let agent = an_agent_with_runner(&workspace).await;
        let _agent = CommittedRow::new(agent.id, "users", &url);
        let _workspace = CommittedRow::new(workspace_id, "workspaces", &url);
        let nightly = a_due_loop(&workspace, &owner, &agent, DAILY_NINE).await;
        let mut lock = observer.begin().await.expect("a lock transaction");
        let locked = db::query!(lock, "SELECT id FROM workspaces WHERE id = {workspace_id} FOR UPDATE")
            .scalar::<Uuid>()
            .await
            .expect("the workspace lock");
        assert_eq!(locked, Some(workspace_id));

        let release = async {
            tokio::time::timeout(CLAIM_TIMEOUT, async {
                loop {
                    let blocked = db::query!(
                        observer,
                        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
                    )
                    .scalar::<i64>()
                    .await
                    .expect("the number of waiting runs");
                    if blocked == Some(4) {
                        break;
                    }
                }
            })
            .await
            .expect("every run reaches the workspace lock");
            lock.commit().await.expect("the lock was released");
        };
        let run = || Box::pin(run_loop(workspace_id, nightly.id));
        let (first, second, manual, other_manual, ()) = tokio::join!(
            Box::pin(run_due_loops()),
            Box::pin(run_due_loops()),
            run(),
            run(),
            release
        );
        first.expect("the first scheduler tick finished");
        second.expect("the second scheduler tick finished");

        for result in [manual, other_manual] {
            if let Err(error) = result {
                assert_eq!(error.status(), 409);
            }
        }
        assert_eq!(runs_of(nightly.id).await.len(), 1);
        assert_eq!(reload(nightly.id).await.next_run_at, Some(at(NEXT)));
    });
    scheduler.scope(async || exercise.await).await;
}

// The workspace timezone controls scheduled run times.
// GIVEN a UTC workspace with a loop due Jan 4 at 09:00, and an admin and a plain member
// WHEN the member tries to change the timezone and the admin tries Mars/Olympus then America/New_York
// THEN the member gets 403, the invalid timezone gets 422 without moving the next run,
// AND the valid timezone moves the next run to Jan 4 at 14:00 UTC.
#[laravel::test]
async fn changing_the_workspace_timezone_reschedules_its_loops(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let cara = a_user("cara@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    join(&acme, &cara, "admin").await;
    let agent = an_agent(&acme).await;
    let nightly = a_due_loop(&acme, &ada, &agent, DAILY_NINE).await;
    app.travel_to(at("2027-01-04T08:00:00Z"));

    let target = "/api/workspaces/acme";
    app.patch(target)
        .json(json!({ "timezone": "America/New_York" }))
        .acting_as(&bob)
        .await
        .assert_forbidden();
    app.patch(target)
        .json(json!({ "timezone": "Mars/Olympus" }))
        .acting_as(&cara)
        .await
        .assert_unprocessable()
        .assert_invalid(&["timezone"]);
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at(DUE)));

    let changed = app
        .patch(target)
        .json(json!({ "timezone": "America/New_York" }))
        .acting_as(&cara)
        .await
        .assert_ok()
        .json();

    assert_eq!(changed["timezone"], "America/New_York");
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at("2027-01-04T14:00:00Z")));
}

// Deleting a loop keeps its run history.
// GIVEN a turned-off loop with a session started by Run now
// WHEN its owner deletes it
// THEN the reply is 204, the loop is gone and the session remains with no loop id.
#[laravel::test]
async fn deleting_a_loop_keeps_its_runs(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme).await;
    let nightly = a_loop(&acme, &ada, Some(&agent)).await;
    let target = loop_url("acme", nightly.id);
    app.post(format!("{target}/runs"))
        .acting_as(&ada)
        .await
        .assert_created();
    let [session] = runs_of(nightly.id).await.try_into().expect("one run");

    app.delete(&target).acting_as(&ada).await.assert_no_content();

    app.assert_database_count("loops", 0).await;
    let retained = AgentSession::find_or_fail(session.id).await.expect("the session stays");
    assert_eq!(retained.loop_id, None);
}
