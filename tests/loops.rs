#[expect(dead_code, reason = "the shared race fixtures have helpers other test files use")]
mod common;

#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[path = "common/agents.rs"]
mod agents;

use std::time::Duration;

use agents::an_agent_with_runner;
use app::actions::agent_sessions::stop_session;
use app::actions::loops::{run_due_loops, run_loop};
use app::models::{AgentSession, Hue, Loop, Project, SessionEntry, SessionStatus, User, Workspace};
use common::{CommittedRow, committing};
use laravel::db;
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use laravel::time::civil::Date;
use roster::{a_user, a_workspace, join, join_disabled};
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

async fn a_loop(workspace: &Workspace, owner: &User, agent: Option<&User>, recurrence: &str, due: bool) -> Loop {
    create!(Loop {
        workspace_id: workspace.id,
        owner_id: owner.id,
        agent_id: agent.map(|agent| agent.id),
        title: "Nightly",
        instructions: INSTRUCTIONS,
        recurrence,
        starts_on: STARTS_ON.parse::<Date>().expect("a date"),
        enabled: due,
        next_run_at: due.then(|| at(DUE)),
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
    let agent = an_agent_with_runner(&beta, "Builder", "online").await;
    let foreign = a_loop(&beta, &bob, Some(&agent), DAILY_NINE, false).await;
    app.post(format!("{}/runs", loop_url("beta", foreign.id)))
        .acting_as(&bob)
        .await
        .assert_created();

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
    app.post(format!("{target}/duplicate"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    app.post(format!("{target}/runs"))
        .acting_as(&ada)
        .await
        .assert_not_found();
    let sessions = app
        .get(format!("/api/workspaces/acme/sessions?loop_id={}", foreign.id))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(sessions, json!([]));
    assert_eq!(reload(foreign.id).await.title, "Nightly");
    app.assert_database_count("loops", 1).await;
    assert_eq!(runs_of(foreign.id).await.len(), 1);
}

// The loop owner and a workspace admin can edit a loop.
// GIVEN Dan's loop and an admin called Cara
// WHEN Dan renames the loop and Cara transfers it to Ada
// THEN both changes succeed, and Dan can no longer edit the loop.
#[laravel::test]
async fn only_the_owner_or_a_workspace_manager_can_change_a_loop(app: Application) {
    let (ada, cara, dan) = (
        a_user("ada@example.com").await,
        a_user("cara@example.com").await,
        a_user("dan@example.com").await,
    );
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &cara, "admin").await;
    join(&acme, &dan, "member").await;
    let nightly = a_loop(&acme, &dan, None, DAILY_NINE, false).await;
    let target = loop_url("acme", nightly.id);

    app.patch(&target)
        .json(json!({ "title": "  Daily  " }))
        .acting_as(&dan)
        .await
        .assert_ok()
        .assert_json_path("title", "Daily");
    app.patch(&target)
        .json(json!({ "title": "   " }))
        .acting_as(&dan)
        .await
        .assert_unprocessable()
        .assert_invalid(&["title"]);
    app.patch(&target)
        .json(json!({ "owner_id": ada.id }))
        .acting_as(&cara)
        .await
        .assert_ok()
        .assert_json_path("owner.user_id", ada.id.to_string());
    app.patch(&target)
        .json(json!({ "title": "Mine" }))
        .acting_as(&dan)
        .await
        .assert_forbidden();
}

#[laravel::test]
async fn creating_a_loop_applies_defaults_or_validates_the_complete_request(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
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
            json!({ "title": "   ", "description": "" }),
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
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, false).await;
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
// AND a third due loop whose owner is removed turns off without a session.
// AND loops missed on Jan 3 open no sessions, advancing the daily loop and turning off the one-time loop.
#[laravel::test]
async fn a_due_loop_runs_then_advances_or_turns_off(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let daily = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    let removed = a_user("removed@example.com").await;
    join_disabled(&acme, &removed).await;
    let disabled = a_loop(&acme, &removed, Some(&agent), DAILY_NINE, true).await;
    let once_rule = "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=1";
    let once = a_loop(&acme, &ada, Some(&agent), once_rule, true).await;
    let mut missed_daily = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    let mut missed_once = a_loop(&acme, &ada, Some(&agent), once_rule, true).await;
    let starts_on = "2027-01-03".parse::<Date>().expect("a date");
    let next_run_at = Some(at("2027-01-03T09:00:00Z"));
    update!(missed_daily { starts_on, next_run_at })
        .await
        .expect("a missed daily run");
    update!(missed_once { starts_on, next_run_at })
        .await
        .expect("a missed one-time run");
    app.travel_to(at(TICK));

    run_due_loops().await.expect("a scheduler tick");

    for (loop_id, next, run_count) in [
        (daily.id, Some(at(NEXT)), 1),
        (once.id, None, 1),
        (disabled.id, None, 0),
        (missed_daily.id, Some(at(NEXT)), 0),
        (missed_once.id, None, 0),
    ] {
        let runs = runs_of(loop_id).await;
        assert_eq!(runs.len(), run_count, "loop {loop_id}");
        if let Some(session) = runs.first() {
            assert_eq!(session.started_by_id, ada.id);
            let prompt = SessionEntry::first_where(SessionEntry::session_id.eq(session.id))
                .await
                .expect("a query")
                .expect("a prompt");
            assert_eq!(prompt.body["text"], INSTRUCTIONS);
        }

        let updated = reload(loop_id).await;
        assert_eq!(updated.next_run_at, next);
        assert_eq!(updated.enabled, next.is_some());
    }
}

// A tick that comes late still runs the loop.
// GIVEN a daily loop due at 09:00 UTC on Jan 4
// WHEN the scheduler first ticks at 09:09
// THEN one session opens and the next run is Jan 5 at 09:00
#[laravel::test]
async fn a_loop_nine_minutes_late_still_runs(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    app.travel_to(at("2027-01-04T09:09:00Z"));

    run_due_loops().await.expect("a scheduler tick");

    assert_eq!(runs_of(nightly.id).await.len(), 1);
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at(NEXT)));
}

// The schedule preview takes an old start date but not an absurd one.
// GIVEN a daily schedule on Jan 4 2027
// WHEN we preview it from Jan 4 2024 and then from Dec 31 9999
// THEN the first reply lists the next three runs
// AND the second is 422 on the start date
#[laravel::test]
async fn the_preview_accepts_an_old_start_date_and_refuses_an_absurd_one(app: Application) {
    let ada = a_user("ada@example.com").await;
    a_workspace(&ada, "acme").await;
    app.travel_to(at(TICK));
    let preview = |starts_on: &str| {
        app.post(format!("{}/preview", loops_url("acme")))
            .json(json!({ "recurrence": DAILY_NINE, "starts_on": starts_on }))
            .acting_as(&ada)
    };

    let upcoming = [NEXT, "2027-01-06T09:00:00Z", "2027-01-07T09:00:00Z"].map(at);
    preview("2024-01-04")
        .await
        .assert_ok()
        .assert_json_path("upcoming_runs", json!(upcoming));
    preview("9999-12-31")
        .await
        .assert_unprocessable()
        .assert_invalid(&["starts_on"]);
}

// A disconnected runner causes the scheduler to skip a due loop.
// GIVEN a due loop whose runner is registered but disconnected
// WHEN the scheduler ticks and the owner selects Run now
// THEN the tick advances, Run now says "Builder is offline.", and no session opens.
#[laravel::test]
async fn a_due_loop_skips_an_offline_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "disconnected").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    app.travel_to(at(TICK));

    run_due_loops().await.expect("a scheduler tick");
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at(NEXT)));
    assert!(runs_of(nightly.id).await.is_empty());

    app.post(format!("{}/runs", loop_url("acme", nightly.id)))
        .acting_as(&ada)
        .await
        .assert_conflict()
        .assert_json_path("message", "Builder is offline.");
    assert!(runs_of(nightly.id).await.is_empty());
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
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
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

// A stopped run that holds its queue does not block the next run.
// GIVEN a run stopped while its runner is away, with its prompt still unsent
// WHEN the owner selects Run now again
// THEN a second session opens
#[laravel::test]
async fn a_held_queue_does_not_block_the_next_run(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, false).await;
    let runs_url = format!("{}/runs", loop_url("acme", nightly.id));
    app.post(&runs_url).acting_as(&ada).await.assert_created();
    let mut run = runs_of(nightly.id).await.remove(0);
    let status = SessionStatus::Running;
    update!(run { status }).await.expect("running");
    stop_session(acme.id, run.id, ada.id).await.expect("a stop");

    app.post(&runs_url).acting_as(&ada).await.assert_created();

    assert_eq!(runs_of(nightly.id).await.len(), 2);
}

// One tick runs every due loop, however many there are.
// GIVEN 101 loops due at 09:00 UTC, one more than a batch
// WHEN the scheduler ticks once at 09:00:30
// THEN 101 sessions open
#[laravel::test]
async fn one_tick_runs_more_than_a_batch_of_due_loops(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    for _ in 0..101 {
        a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    }
    app.travel_to(at(TICK));

    run_due_loops().await.expect("a scheduler tick");

    app.assert_database_count("agent_sessions", 101).await;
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
        let agent = an_agent_with_runner(&workspace, "Builder", "online").await;
        let _agent = CommittedRow::new(agent.id, "users", &url);
        let _workspace = CommittedRow::new(workspace_id, "workspaces", &url);
        let nightly = a_loop(&workspace, &owner, Some(&agent), DAILY_NINE, true).await;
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
        let run = || Box::pin(run_loop(workspace_id, &owner, nightly.id));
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
// WHEN the member tries to change the timezone and the admin tries an unknown zone then America/New_York
// THEN the member gets 403, the invalid timezone gets 422 without moving the next run,
// AND the valid timezone moves the next run to Jan 4 at 14:00 UTC.
#[laravel::test]
async fn changing_the_workspace_timezone_reschedules_its_loops(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let cara = a_user("cara@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    join(&acme, &cara, "admin").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, true).await;
    app.travel_to(at("2027-01-04T08:00:00Z"));

    let target = "/api/workspaces/acme";
    app.patch(target)
        .json(json!({ "timezone": "America/New_York" }))
        .acting_as(&bob)
        .await
        .assert_forbidden();
    app.patch(target)
        .json(json!({ "timezone": "Mars/Olympus", "session_close_days": 7 }))
        .acting_as(&cara)
        .await
        .assert_unprocessable()
        .assert_invalid(&["timezone"]);
    assert_eq!(reload(nightly.id).await.next_run_at, Some(at(DUE)));
    assert_eq!(
        Workspace::find_or_fail(acme.id)
            .await
            .expect("a workspace")
            .session_close_days,
        3
    );

    let changed = app
        .patch(target)
        .json(json!({ "timezone": "America/New_York" }))
        .acting_as(&cara)
        .await
        .assert_ok()
        .json();

    assert_eq!(changed["timezone"], "America/New_York");
    let due_in_new_york = Some(at("2027-01-04T14:00:00Z"));
    assert_eq!(reload(nightly.id).await.next_run_at, due_in_new_york);

    app.travel_to(at("2027-01-04T14:00:30Z"));
    app.patch(target)
        .json(json!({ "timezone": "America/New_York" }))
        .acting_as(&cara)
        .await
        .assert_ok();
    assert_eq!(reload(nightly.id).await.next_run_at, due_in_new_york);
}

// Deleting a loop keeps its run history.
// GIVEN a turned-off loop with a session started by Run now
// WHEN its owner deletes it
// THEN the reply is 204, the loop is gone and the session remains with no loop id.
#[laravel::test]
async fn deleting_a_loop_keeps_its_runs(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_agent_with_runner(&acme, "Builder", "online").await;
    let nightly = a_loop(&acme, &ada, Some(&agent), DAILY_NINE, false).await;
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
