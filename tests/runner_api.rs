#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::actions::oauth::RUNNER_CLIENT_ID;
use app::actions::runners::sweep_runners;
use app::models::{Connection, Runner, User, UserKind, Workspace};
use app::runner::{AgentState, RunnerKey, RunnerRegistry};
use laravel::model::create;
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

// AC-35
// GIVEN an online, a starting and a disconnected runner in "acme"
// WHEN a member, an outsider and then the owner delete the online one, and the owner the other two
// THEN only the owner deletes them, each with the next sync id, and every row is gone
#[laravel::test]
async fn an_admin_deletes_a_runner_in_any_state(app: Application) {
    let (owner, member, outsider) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("out@example.com").await,
    );
    let acme = a_workspace(&owner, "acme").await;
    join(&acme, &member, "member").await;
    let live = a_new_agents_runner(&acme, "Live", "live", "online").await;
    let starting = a_new_agents_runner(&acme, "Starter", "starting", "disconnected").await;
    let dead = a_new_agents_runner(&acme, "Builder", "dead", "disconnected").await;
    laravel::resolve::<RunnerRegistry>()
        .await
        .expect("a registry")
        .start(key(&starting), tokio::sync::mpsc::channel(1).0);
    let before = last_sync_id(&acme).await;

    app.delete(target(&live)).acting_as(&member).await.assert_forbidden();
    app.delete(target(&live)).acting_as(&outsider).await.assert_not_found();
    let deleted = app.delete(target(&live)).acting_as(&owner).await.assert_ok().json();
    for runner in [&starting, &dead] {
        app.delete(target(runner)).acting_as(&owner).await.assert_ok();
    }

    assert_eq!(deleted["sync_id"], before + 1);
    assert_eq!(last_sync_id(&acme).await, before + 3);
    for runner in [&live, &starting, &dead] {
        assert!(Runner::find(runner.id).await.expect("a query").is_none());
    }
}

// AC-31
// GIVEN an agent whose runner was signed in by a member, and one signed in by the owner
// WHEN an admin disables that member
// THEN the member's runner connection is revoked and its socket is told 4401 "connection revoked"
// AND the owner's runner connection stays live
#[laravel::test]
async fn disabling_a_member_revokes_the_runners_they_signed_in(app: Application) {
    let owner = a_user("owner@example.com").await;
    let sam = a_user("sam@example.com").await;
    let acme = a_workspace(&owner, "acme").await;
    join(&acme, &sam, "member").await;
    let (builder, reviewer) = (
        an_agent(&acme, "Builder", true).await,
        an_agent(&acme, "Reviewer", true).await,
    );
    let signed_in_by = async |agent: &User, granter: &User| {
        create!(Connection {
            workspace_id: acme.id,
            user_id: agent.id,
            client_id: RUNNER_CLIENT_ID,
            scope: "write",
            secret_hash: vec![1],
            expires_at: laravel::now().plus(30.days()).timestamp(),
            granted_by: granter.id,
        })
        .await
        .expect("a runner connection")
    };
    let (sams, owners) = (
        signed_in_by(&builder, &sam).await,
        signed_in_by(&reviewer, &owner).await,
    );
    let (sender, mut closed) = tokio::sync::mpsc::channel(1);
    laravel::resolve::<RunnerRegistry>()
        .await
        .expect("a registry")
        .register(
            RunnerKey {
                workspace_id: acme.id,
                user_id: builder.id,
            },
            sender,
        );

    app.patch(format!("/api/workspaces/acme/members/{}", sam.id))
        .json(json!({ "status": "disabled" }))
        .acting_as(&owner)
        .await
        .assert_ok();

    let close = closed.recv().await.expect("a close");
    assert_eq!((close.code, close.reason.as_str()), (4401, "connection revoked"));
    assert!(
        Connection::find_or_fail(sams.id)
            .await
            .expect("a connection")
            .revoked_at
            .is_some()
    );
    assert!(
        Connection::find_or_fail(owners.id)
            .await
            .expect("a connection")
            .revoked_at
            .is_none()
    );
}
