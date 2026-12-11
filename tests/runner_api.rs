#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::actions::runners::sweep_runners;
use app::models::{Runner, User, UserKind, Workspace};
use app::runner::{AgentState, RunnerKey, RunnerRegistry};
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};

async fn an_agent(workspace: &Workspace, name: &str, is_active: bool) -> User {
    let agent = create!(User {
        name: name,
        email: format!("{}@agents.invalid", name.to_lowercase()),
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    if is_active {
        join(workspace, &agent, "member").await;
    } else {
        join_disabled(workspace, &agent).await;
    }
    agent
}

async fn a_runner(workspace: &Workspace, agent: &User, name: &str, status: &str) -> Runner {
    create!(Runner {
        workspace_id: workspace.id,
        user_id: agent.id,
        name: name,
        status: status,
        status_changed_at: laravel::now(),
    })
    .await
    .expect("a runner")
}

async fn a_new_agents_runner(workspace: &Workspace, agent_name: &str, name: &str, status: &str) -> Runner {
    let agent = an_agent(workspace, agent_name, true).await;

    a_runner(workspace, &agent, name, status).await
}

fn key(runner: &Runner) -> RunnerKey {
    RunnerKey {
        workspace_id: runner.workspace_id,
        user_id: runner.user_id,
    }
}

async fn assert_swept(runner: &Runner) {
    let row = Runner::find_or_fail(runner.id).await.expect("a row");

    assert_eq!(row.status, "disconnected");
    assert_eq!(row.status_reason.as_deref(), Some("host restarted"));
}

fn url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/runners")
}

fn target(runner: &Runner) -> String {
    format!("{}/{}", url("acme"), runner.id)
}

// AC-6
// AC-25
// GIVEN online runners in two workspaces, one set to Working and one to Asking, and a disconnected one
// WHEN the startup sweep runs
// THEN every online row reads disconnected "host restarted", one change per workspace is recorded, the
// disconnected row is untouched, and a fresh registry reads every runner as disconnected
#[laravel::test]
async fn the_startup_sweep_disconnects_every_online_runner(_app: Application) {
    let owner = a_user("owner@example.com").await;
    let (acme, beta) = (a_workspace(&owner, "acme").await, a_workspace(&owner, "beta").await);
    let (acme_agent, beta_agent) = (
        an_agent(&acme, "Builder", true).await,
        an_agent(&beta, "Reviewer", true).await,
    );
    let working = a_runner(&acme, &acme_agent, "laptop", "online").await;
    let asking = a_new_agents_runner(&acme, "Asker", "desktop", "online").await;
    let other = a_runner(&beta, &beta_agent, "server", "online").await;
    let idle = a_new_agents_runner(&acme, "Idler", "old", "disconnected").await;
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key(&working), sender);
    registry.set_state(&key(&working), generation, AgentState::Working);
    let (acme_before, beta_before) = (last_sync_id(&acme).await, last_sync_id(&beta).await);

    sweep_runners().await.expect("a sweep");

    for runner in [&working, &asking, &other] {
        assert_swept(runner).await;
    }
    assert_eq!(Runner::find_or_fail(idle.id).await.expect("a row").status_reason, None);
    assert_eq!(last_sync_id(&acme).await, acme_before + 1);
    assert_eq!(last_sync_id(&beta).await, beta_before + 1);

    let fresh = RunnerRegistry::default();
    for runner in [&working, &asking, &other] {
        assert_eq!(fresh.state(&key(runner)), AgentState::Disconnected);
    }
}

// AC-15
// GIVEN runners of a removed agent and of an active agent in "acme"
// WHEN a member lists runners
// THEN the active agent's runners come ordered by name with the agent name and state, and the removed
// agent's are left out
#[laravel::test]
async fn the_list_leaves_out_removed_agents(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let (builder, gone) = (
        an_agent(&acme, "Builder", true).await,
        an_agent(&acme, "Gone", false).await,
    );
    let helper = an_agent(&acme, "Helper", true).await;
    a_runner(&acme, &helper, "b-laptop", "disconnected").await;
    a_runner(&acme, &builder, "a-laptop", "disconnected").await;
    a_runner(&acme, &gone, "ghost", "disconnected").await;

    let listed = app.get(url("acme")).acting_as(&ada).await.assert_ok().json();

    let names: Vec<&str> = listed
        .as_array()
        .expect("a list")
        .iter()
        .map(|runner| runner["name"].as_str().expect("a name"))
        .collect();
    assert_eq!(names, ["a-laptop", "b-laptop"]);
    assert_eq!(listed[0]["agent_name"], "Builder");
    assert_eq!(listed[0]["state"], "disconnected");
}

// AC-16
// GIVEN a runner in "acme" and one in "beta"
// WHEN the members of each and an outsider list runners
// THEN each member sees only their own workspace's runner and anyone else gets 404
#[laravel::test]
async fn a_list_never_shows_another_workspaces_runner(app: Application) {
    let (ada, bob, outsider) = (
        a_user("ada@example.com").await,
        a_user("bob@example.com").await,
        a_user("out@example.com").await,
    );
    let (acme, beta) = (a_workspace(&ada, "acme").await, a_workspace(&bob, "beta").await);
    a_workspace(&outsider, "gamma").await;
    let (builder, other) = (
        an_agent(&acme, "Builder", true).await,
        an_agent(&beta, "Other", true).await,
    );
    a_runner(&acme, &builder, "mine", "disconnected").await;
    a_runner(&beta, &other, "secret", "disconnected").await;

    let acme_list = app.get(url("acme")).acting_as(&ada).await.assert_ok().json();
    let beta_list = app.get(url("beta")).acting_as(&bob).await.assert_ok().json();

    assert_eq!(acme_list.as_array().expect("a list").len(), 1);
    assert_eq!(acme_list[0]["name"], "mine");
    assert_eq!(beta_list.as_array().expect("a list").len(), 1);
    assert_eq!(beta_list[0]["name"], "secret");
    app.get(url("acme")).acting_as(&outsider).await.assert_not_found();
    app.get(url("acme")).acting_as(&bob).await.assert_not_found();
}

// AC-15
// GIVEN a disconnected and an online runner in "acme"
// WHEN a member, an outsider and then the owner delete the disconnected one, and the owner the online one
// THEN only the owner deletes it, with the next sync id, and the online one is 409 and stays
#[laravel::test]
async fn an_admin_deletes_a_disconnected_runner(app: Application) {
    let (owner, member, outsider) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("out@example.com").await,
    );
    let acme = a_workspace(&owner, "acme").await;
    join(&acme, &member, "member").await;
    let builder = an_agent(&acme, "Builder", true).await;
    let dead = a_runner(&acme, &builder, "dead", "disconnected").await;
    let live_agent = an_agent(&acme, "Live", true).await;
    let live = a_runner(&acme, &live_agent, "live", "online").await;
    let before = last_sync_id(&acme).await;

    app.delete(target(&dead)).acting_as(&member).await.assert_forbidden();
    app.delete(target(&dead)).acting_as(&outsider).await.assert_not_found();
    app.delete(target(&live)).acting_as(&owner).await.assert_status(409);
    let deleted = app.delete(target(&dead)).acting_as(&owner).await.assert_ok().json();

    assert_eq!(deleted["sync_id"], before + 1);
    assert!(Runner::find(dead.id).await.expect("a query").is_none());
    assert!(Runner::find(live.id).await.expect("a query").is_some());
}

// AC-16
// GIVEN a runner in "beta"
// WHEN the owner of "acme" deletes it through "acme", and then deletes an unknown id
// THEN both are 404 and the runner stays
#[laravel::test]
async fn another_workspaces_runner_cannot_be_deleted(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    a_workspace(&ada, "acme").await;
    let beta = a_workspace(&bob, "beta").await;
    let other = an_agent(&beta, "Other", true).await;
    let foreign = a_runner(&beta, &other, "foreign", "disconnected").await;

    app.delete(target(&foreign)).acting_as(&ada).await.assert_not_found();
    app.delete(format!("{}/{}", url("acme"), Uuid::new_v4()))
        .acting_as(&ada)
        .await
        .assert_not_found();

    assert!(Runner::find(foreign.id).await.expect("a query").is_some());
}

// AC-15
// GIVEN an agent with a runner in "acme"
// WHEN an admin removes the agent through the agents endpoint, and another agent through the members endpoint
// THEN each one's runners are deleted and a Delete change is recorded in the same sync id as the removal
#[laravel::test]
async fn removing_an_agent_deletes_its_runners(app: Application) {
    let owner = a_user("owner@example.com").await;
    let acme = a_workspace(&owner, "acme").await;
    let (builder, reviewer) = (
        an_agent(&acme, "Builder", true).await,
        an_agent(&acme, "Reviewer", true).await,
    );
    let first = a_runner(&acme, &builder, "laptop", "online").await;
    let second = a_runner(&acme, &reviewer, "desktop", "disconnected").await;
    let before = last_sync_id(&acme).await;

    app.delete(format!("/api/workspaces/acme/agents/{}", builder.id))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.patch(format!("/api/workspaces/acme/members/{}", reviewer.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    assert!(Runner::find(first.id).await.expect("a query").is_none());
    assert!(Runner::find(second.id).await.expect("a query").is_none());
    assert_eq!(last_sync_id(&acme).await, before + 2);
}

// AC-6
// GIVEN a runner of a removed agent and a runner of an active agent
// WHEN the startup sweep runs
// THEN the removed agent's runner is deleted and the other is kept
#[laravel::test]
async fn the_sweep_deletes_runners_of_removed_agents(_app: Application) {
    let owner = a_user("owner@example.com").await;
    let acme = a_workspace(&owner, "acme").await;
    let (gone, builder) = (
        an_agent(&acme, "Gone", false).await,
        an_agent(&acme, "Builder", true).await,
    );
    let orphan = a_runner(&acme, &gone, "ghost", "disconnected").await;
    let kept = a_runner(&acme, &builder, "laptop", "disconnected").await;
    let before = last_sync_id(&acme).await;

    sweep_runners().await.expect("a sweep");

    assert!(Runner::find(orphan.id).await.expect("a query").is_none());
    assert!(Runner::find(kept.id).await.expect("a query").is_some());
    assert_eq!(last_sync_id(&acme).await, before + 1);
}

// AC-15
// GIVEN a disconnected row whose key is starting
// WHEN an admin deletes it
// THEN it is 409 and the row stays
#[laravel::test]
async fn a_starting_runner_cannot_be_deleted(app: Application) {
    let owner = a_user("owner@example.com").await;
    let acme = a_workspace(&owner, "acme").await;
    let builder = an_agent(&acme, "Builder", true).await;
    let starting = a_runner(&acme, &builder, "laptop", "disconnected").await;
    laravel::resolve::<RunnerRegistry>()
        .await
        .expect("a registry")
        .start(key(&starting));

    app.delete(target(&starting)).acting_as(&owner).await.assert_status(409);

    assert!(Runner::find(starting.id).await.expect("a query").is_some());
}
