use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::actions::connections::create_api_key;
use app::models::{
    AgentSession, CodeHost, CodeHostKind, CodeHostState, PullRequest, PullRequestIssue, PullRequestState, Repository,
    SessionEntry, SessionEntryKind, SessionStatus, User, Workspace,
};
use laravel::db::Json;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use serde_json::Value;

use http::{a_project, an_api_key, an_issue};
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, an_agent, join, last_sync_id};

const OVERVIEW: &str = "/api/workspaces/acme/overview";
const CREATED: &str = "2027-01-04T09:00:00Z";
const LATER: &str = "2027-01-20T09:00:00Z";
const UNKNOWN_ID: &str = "00000000-0000-4000-8000-000000000000";
const ITEM_CHARS: usize = 80;
const HEADING_CHARS: usize = 40;
const IDS_PER_BLOCK: usize = 50;
const BLOCKS_PER_PAGE: usize = 30;

struct Acme {
    owner: User,
    workspace: Workspace,
    agent: User,
    agent_key: String,
    project: Value,
}

async fn acme(app: &Application) -> Acme {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let agent = an_agent(&workspace, "Builder").await;
    let agent_key = a_key(&workspace, &agent, None).await;
    let project = a_project(app, "acme", &owner, "DEN").await;

    Acme {
        owner,
        workspace,
        agent,
        agent_key,
        project,
    }
}

async fn a_key(workspace: &Workspace, user: &User, project_ids: Option<Vec<Uuid>>) -> String {
    create_api_key(workspace.id, user.id, "runner", "write", None, project_ids.map(Json))
        .await
        .expect("a key")
        .1
}

fn writer(agent: &User) -> Value {
    json!({
        "agent_id": agent.id,
        "recurrence": "FREQ=DAILY;BYHOUR=9;BYMINUTE=0",
        "starts_on": "2027-01-04",
        "instructions": "Write the Overview",
    })
}

async fn set_up(app: &Application, url: &str, user: &User, agent: &User) -> Value {
    app.put(url)
        .json(writer(agent))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

async fn seen_by(app: &Application, url: &str, user: &User) -> Value {
    app.get(url).acting_as(user).await.assert_ok().json()
}

fn page_of(blocks: Value) -> Value {
    json!({ "title": "News", "blocks": blocks })
}

fn id_of(value: &Value, field: &str) -> Uuid {
    value[field].as_str().expect("an id").parse().expect("a uuid")
}

// The waiting list, with each row named by its issue key or its question.
fn waiting_names(view: &Value) -> Vec<&str> {
    let mut names: Vec<&str> = view["waiting"]
        .as_array()
        .expect("a waiting list")
        .iter()
        .map(|row| row["issue_key"].as_str().or(row["question"].as_str()).expect("a name"))
        .collect();
    names.sort_unstable();

    names
}

async fn a_pull_request(workspace_id: Uuid, project_id: Uuid, issue_id: Uuid) -> Uuid {
    let host = create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: "101",
        account_name: "acme",
        installation_id: workspace_id.to_string(),
    })
    .await
    .expect("a code host");
    let repository = create!(Repository {
        workspace_id,
        code_host_id: host.id,
        host_repository_id: 201,
        path: "acme/api",
        project_id,
    })
    .await
    .expect("a repository");
    let pull_request = create!(PullRequest {
        workspace_id,
        repository_id: repository.id,
        number: 7,
        title: "Cap retries",
        state: PullRequestState::Open,
        head_sha: "a".repeat(40),
    })
    .await
    .expect("a pull request");
    create!(PullRequestIssue {
        pull_request_id: pull_request.id,
        issue_id,
    })
    .await
    .expect("a link");

    pull_request.id
}

async fn a_question(workspace: &Workspace, agent: &User, asker: &User, project_id: Option<Uuid>, title: &str) {
    let session = create!(AgentSession {
        workspace_id: workspace.id,
        agent_id: agent.id,
        project_id,
        started_by_id: asker.id,
        title: "Session",
        status: SessionStatus::Asking,
        last_activity_at: laravel::now(),
        started_at: laravel::now(),
    })
    .await
    .expect("a session");
    create!(SessionEntry {
        workspace_id: workspace.id,
        session_id: session.id,
        kind: SessionEntryKind::Question,
        body: json!({ "question": title, "options": [], "recommended": null, "answer": null }),
        sent_at: laravel::now(),
    })
    .await
    .expect("a question");
}

// Setting up an Overview again changes its one loop.
// GIVEN a project with no Overview
// WHEN its owner sets one up with an agent, then again with another agent
// THEN one enabled loop of that project, owned by the caller, powers it and now has the other agent
// AND a member who neither owns the loop nor manages the workspace gets 403
// AND a paused Overview stays paused when it is saved
// AND an Overview whose agent was removed has no agent, and starts again with a new one
#[laravel::test]
async fn setting_up_an_overview_again_changes_its_one_loop(app: Application) {
    let acme = acme(&app).await;
    let other = an_agent(&acme.workspace, "Writer").await;
    let member = a_user("member@example.com").await;
    join(&acme.workspace, &member, "member").await;
    let url = format!("{OVERVIEW}?project=DEN");

    let first = set_up(&app, &url, &acme.owner, &acme.agent).await;
    let second = set_up(&app, &url, &acme.owner, &other).await;
    app.put(&url)
        .json(writer(&acme.agent))
        .acting_as(&member)
        .await
        .assert_forbidden();

    assert_eq!(first["loop"]["enabled"], true);
    assert_eq!(first["loop"]["owner"]["user_id"], acme.owner.id.to_string());
    assert_eq!(first["loop"]["agent"]["user_id"], acme.agent.id.to_string());
    assert_eq!(first["loop"]["project"]["project_id"], acme.project["project_id"]);
    assert_eq!(second["loop"]["loop_id"], first["loop"]["loop_id"]);
    assert_eq!(second["loop"]["agent"]["user_id"], other.id.to_string());

    let loop_id = first["loop"]["loop_id"].as_str().expect("a loop id");
    app.patch(format!("/api/workspaces/acme/loops/{loop_id}"))
        .json(json!({ "enabled": false }))
        .acting_as(&acme.owner)
        .await
        .assert_ok();
    let paused = set_up(&app, &url, &acme.owner, &other).await;
    assert_eq!(paused["loop"]["enabled"], false);

    app.delete(format!("/api/workspaces/acme/agents/{}", other.id))
        .acting_as(&acme.owner)
        .await
        .assert_ok();
    let abandoned = seen_by(&app, &url, &acme.owner).await;
    assert_eq!(abandoned["loop"]["agent"], Value::Null);
    let resumed = set_up(&app, &url, &acme.owner, &acme.agent).await;
    assert_eq!(resumed["loop"]["enabled"], true);

    app.assert_database_count("loops", 1).await;
    app.assert_database_count("overviews", 1).await;
}

async fn as_owner(app: &Application, key: &str, name: &str, arguments: Value) -> Value {
    let result = tool(app, key, name, arguments).await;
    assert_ne!(result["isError"], true, "{name}: {result}");

    result["structuredContent"].clone()
}

// Old work at CREATED, then work that changed at LATER, more than 7 days after.
async fn a_fortnight_of_work(app: &Application, acme: &Acme) -> (Value, Value, Uuid) {
    app.travel_to(CREATED.parse::<Timestamp>().expect("a timestamp"));
    let key = an_api_key(app, &acme.owner, "write").await;
    let epic = as_owner(
        app,
        &key,
        "epic_create",
        json!({ "project": "DEN", "title": "Payments" }),
    )
    .await;
    let epic_id = epic["epic"]["epic_id"].clone();
    an_issue(app, "acme", &acme.project, &acme.owner, "Ship refunds").await;
    let in_review = an_issue(app, "acme", &acme.project, &acme.owner, "Cap retries").await;
    an_issue(app, "acme", &acme.project, &acme.owner, "Old work").await;
    an_issue(app, "acme", &acme.project, &acme.owner, "Gift cards").await;
    as_owner(app, &key, "issue_update", json!({ "key": "DEN-1", "epic": epic_id })).await;
    as_owner(app, &key, "issue_update", json!({ "key": "DEN-3", "status": "Done" })).await;
    as_owner(app, &key, "issue_update", json!({ "key": "DEN-4", "status": "Todo" })).await;
    let old = as_owner(
        app,
        &key,
        "release_create",
        json!({ "project": "DEN", "version": "0.9" }),
    )
    .await;
    let shipped = json!({ "release_id": old["release"]["release_id"], "released_on": "2027-01-04" });
    as_owner(app, &key, "release_ship", shipped).await;

    app.travel_to(LATER.parse::<Timestamp>().expect("a timestamp"));
    as_owner(app, &key, "issue_update", json!({ "key": "DEN-1", "status": "Done" })).await;
    let review = json!({ "key": "DEN-2", "status": "In Review", "assignee": "me" });
    as_owner(app, &key, "issue_update", review).await;
    let coming = json!({ "project": "DEN", "version": "1.0", "target_date": "2027-02-01" });
    let release = as_owner(app, &key, "release_create", coming).await;
    let pull_request_id = a_pull_request(
        acme.workspace.id,
        id_of(&acme.project, "project_id"),
        id_of(&in_review, "issue_id"),
    )
    .await;

    (epic_id, release["release"]["release_id"].clone(), pull_request_id)
}

// The chosen agent, and nobody else, reads what happened and writes the page that people then see.
// GIVEN an issue finished long ago, and since then: a finished issue, one in review with a pull request,
// a release to come and one shipped long ago
// WHEN the chosen agent calls overview_get, then another agent, the owner and the chosen agent call overview_write
// THEN overview_get lists only what finished or changed recently, what comes next, and what waits for the owner
// AND only the chosen agent's write is kept and recorded as a live change
// AND GET shows the title, the blocks as sent, the time, and the facts the blocks name
#[laravel::test]
async fn the_chosen_agent_reads_the_facts_and_writes_the_page(app: Application) {
    let acme = acme(&app).await;
    let (epic_id, release_id, pull_request_id) = a_fortnight_of_work(&app, &acme).await;
    let other = an_agent(&acme.workspace, "Writer").await;
    let other_key = a_key(&acme.workspace, &other, None).await;
    let owner_key = an_api_key(&app, &acme.owner, "write").await;
    set_up(&app, OVERVIEW, &acme.owner, &acme.agent).await;

    let facts = tool(&app, &acme.agent_key, "overview_get", json!({})).await;

    let url = "https://github.com/acme/api/pull/7";
    let waiting = json!([{
        "kind": "review", "issue_key": "DEN-2", "title": "Cap retries", "project_key": "DEN",
        "since": LATER, "pull_requests": [{ "number": 7, "url": url }],
    }]);
    let epics = json!([{
        "epic_id": epic_id, "project_key": "DEN", "title": "Payments", "state": "done",
        "done_count": 1, "total_count": 1,
    }]);
    let releases = json!([{
        "release_id": release_id, "project_key": "DEN", "name": "1.0", "target_date": "2027-02-01",
        "released_on": null,
    }]);
    let finished = json!([{ "key": "DEN-1", "title": "Ship refunds", "epic_title": "Payments", "done_at": LATER }]);
    let in_progress = json!([{ "key": "DEN-2", "title": "Cap retries", "epic_title": null }]);
    let next = json!([{ "key": "DEN-4", "title": "Gift cards", "epic_title": null }]);
    let covered = json!([{ "key": "DEN", "name": acme.project["name"] }]);
    let changed = json!([{
        "pull_request_id": pull_request_id, "number": 7, "title": "Cap retries", "state": "open",
        "issue_key": "DEN-2",
    }]);
    assert_eq!(
        facts["structuredContent"],
        json!({
            "title": null, "blocks": [], "written_at": null, "since": "2027-01-13T09:00:00Z",
            "finished_issues": finished, "issues_in_progress": in_progress, "next_issues": next,
            "projects": covered,
            "epics": epics, "pull_requests": changed, "releases": releases, "waiting": waiting,
        })
    );

    let link = |kind: &str, id: &Value| format!("{kind}:{}", id.as_str().expect("an id"));
    let items = json!([
        { "text": "Refunds", "link": "issue:DEN-1" },
        { "text": "Payments", "link": link("epic", &epic_id) },
        { "text": "Version 1.0", "link": link("release", &release_id) },
        { "text": "Retries", "link": format!("pull_request:{pull_request_id}") },
        { "text": "Faster pages" },
    ]);
    let blocks = json!([
        { "type": "list", "heading": "Done", "items": items },
        { "type": "goals", "epic_ids": [epic_id], "aside": true },
        { "type": "pull_requests", "pull_request_ids": [pull_request_id] },
        { "type": "releases", "release_ids": [release_id] },
    ]);
    let before = last_sync_id(&acme.workspace).await;
    for key in [&other_key, &owner_key] {
        let refused = tool(&app, key, "overview_write", page_of(json!([]))).await;
        failure_text(&refused);
    }
    let written = tool(&app, &acme.agent_key, "overview_write", page_of(blocks.clone())).await;
    assert_eq!(written["structuredContent"], json!({ "written": true }), "{written}");
    assert_eq!(last_sync_id(&acme.workspace).await, before + 1);

    let mut view = seen_by(&app, OVERVIEW, &acme.owner).await;
    view.as_object_mut().expect("an object").remove("loop");
    let pull_requests = json!([{
        "pull_request_id": pull_request_id, "project_key": "DEN", "title": "Cap retries", "number": 7,
        "url": url, "state": "open", "updated_at": LATER,
    }]);
    assert_eq!(
        view,
        json!({
            "title": "News", "blocks": blocks, "written_at": LATER, "is_workspace_writer": false,
            "is_agent_offline": true,
            "waiting": waiting, "epics": epics, "pull_requests": pull_requests, "releases": releases,
            "projects": [],
        })
    );
}

// The workspace agent writes the page of a project until that project has its own writer.
// GIVEN an agent chosen for the workspace Overview only
// WHEN it writes the page of DEN, then DEN gets another agent and it writes again
// THEN the owner sees the first page, marked as written by the workspace writer, and its title on the workspace page
// AND the second write is refused
#[laravel::test]
async fn the_workspace_agent_writes_a_project_without_its_own_writer(app: Application) {
    let acme = acme(&app).await;
    let other = an_agent(&acme.workspace, "Writer").await;
    let url = format!("{OVERVIEW}?project=DEN");
    set_up(&app, OVERVIEW, &acme.owner, &acme.agent).await;
    let mut page = page_of(json!([]));
    page["project"] = json!("DEN");

    let written = tool(&app, &acme.agent_key, "overview_write", page.clone()).await;
    assert_eq!(written["structuredContent"], json!({ "written": true }), "{written}");
    let view = seen_by(&app, &url, &acme.owner).await;
    assert_eq!(view["title"], "News");
    assert_eq!(view["is_workspace_writer"], true);
    let workspace_view = seen_by(&app, OVERVIEW, &acme.owner).await;
    assert_eq!(view["projects"], json!([]));
    assert_eq!(
        workspace_view["projects"],
        json!([{ "key": "DEN", "name": acme.project["name"], "title": "News" }])
    );

    let own = set_up(&app, &url, &acme.owner, &other).await;
    assert_eq!(own["is_workspace_writer"], false);
    assert_eq!(own["loop"]["agent"]["user_id"], other.id.to_string());
    let refused = tool(&app, &acme.agent_key, "overview_write", page).await;
    failure_text(&refused);
}

// A page that names nothing in its place, or is too long, is refused with the problem named.
// GIVEN the Overview of DEN, and an epic of another project
// WHEN the agent writes that epic, a missing issue, a web link, an unknown field,
// a list item over 80 characters, or a page over the size limit
// THEN each call is refused, the message names the problem, and nothing is written
#[laravel::test]
async fn a_page_with_a_bad_id_link_block_or_size_is_refused(app: Application) {
    let acme = acme(&app).await;
    let owner_key = an_api_key(&app, &acme.owner, "write").await;
    a_project(&app, "acme", &acme.owner, "OPS").await;
    let foreign = tool(
        &app,
        &owner_key,
        "epic_create",
        json!({ "project": "OPS", "title": "Other" }),
    )
    .await;
    let foreign_epic = foreign["structuredContent"]["epic"]["epic_id"].clone();
    let url = format!("{OVERVIEW}?project=DEN");
    set_up(&app, &url, &acme.owner, &acme.agent).await;
    let list = |item: Value| json!([{ "type": "list", "heading": "Now", "items": [item] }]);
    let full = json!({
        "type": "pull_requests",
        "heading": "a".repeat(HEADING_CHARS),
        "pull_request_ids": vec![UNKNOWN_ID; IDS_PER_BLOCK],
    });

    for (blocks, named) in [
        (
            json!([{ "type": "goals", "epic_ids": [foreign_epic] }]),
            foreign_epic.as_str().expect("an id"),
        ),
        (json!([{ "type": "releases", "release_ids": [UNKNOWN_ID] }]), UNKNOWN_ID),
        (list(json!({ "text": "Gone", "link": "issue:DEN-99" })), "DEN-99"),
        (
            list(json!({ "text": "Site", "link": "https://example.com" })),
            "https://example.com",
        ),
        (list(json!({ "text": "a", "color": "red" })), "color"),
        (list(json!({ "text": "a".repeat(ITEM_CHARS + 1) })), "80 characters"),
        (json!(vec![full; BLOCKS_PER_PAGE]), "larger than"),
    ] {
        let mut page = page_of(blocks);
        page["project"] = json!("DEN");
        let refused = tool(&app, &acme.agent_key, "overview_write", page).await;
        let message = failure_text(&refused);
        assert!(message.contains(named), "{named}: {message}");
    }

    assert_eq!(seen_by(&app, &url, &acme.owner).await["title"], Value::Null);
}

// The waiting list holds only the viewer's rows, and a project page only that project's.
// GIVEN issues in review and asking agents for two members, in two projects and in none
// WHEN each member opens the workspace Overview, and one opens the Overview of DEN
// THEN each sees only their own rows, and the DEN page only the DEN rows
#[laravel::test]
async fn a_viewer_sees_only_their_own_waiting_rows_of_the_place(app: Application) {
    let acme = acme(&app).await;
    let owner_key = an_api_key(&app, &acme.owner, "write").await;
    let member = a_user("member@example.com").await;
    join(&acme.workspace, &member, "member").await;
    let ops = a_project(&app, "acme", &acme.owner, "OPS").await;
    for (project, key, assignee) in [
        (&acme.project, "DEN-1", &acme.owner),
        (&acme.project, "DEN-2", &member),
        (&ops, "OPS-1", &acme.owner),
    ] {
        an_issue(&app, "acme", project, &acme.owner, key).await;
        let arguments = json!({ "key": key, "status": "In Review", "assignee": assignee.id });
        let moved = tool(&app, &owner_key, "issue_update", arguments).await;
        assert_ne!(moved["isError"], true, "{moved}");
    }
    let den = Some(id_of(&acme.project, "project_id"));
    a_question(&acme.workspace, &acme.agent, &acme.owner, den, "Asks in DEN").await;
    a_question(&acme.workspace, &acme.agent, &acme.owner, None, "Asks anywhere").await;
    a_question(&acme.workspace, &acme.agent, &member, den, "Asks the member").await;

    let workspace_page = seen_by(&app, OVERVIEW, &acme.owner).await;
    let project_page = seen_by(&app, &format!("{OVERVIEW}?project=DEN"), &acme.owner).await;
    let member_page = seen_by(&app, OVERVIEW, &member).await;

    assert_eq!(
        waiting_names(&workspace_page),
        ["Asks anywhere", "Asks in DEN", "DEN-1", "OPS-1"]
    );
    assert_eq!(waiting_names(&project_page), ["Asks in DEN", "DEN-1"]);
    assert_eq!(waiting_names(&member_page), ["Asks the member", "DEN-2"]);
}

async fn blocks_naming_things_of_beta(app: &Application, beta: &Workspace, bob: &User) -> [Value; 4] {
    let project = a_project(app, "beta", bob, "BET").await;
    let issue = an_issue(app, "beta", &project, bob, "Secret").await;
    let pull_request_id = a_pull_request(beta.id, id_of(&project, "project_id"), id_of(&issue, "issue_id")).await;
    let key = a_key(beta, bob, None).await;
    let epic = as_owner(app, &key, "epic_create", json!({ "project": "BET", "title": "Secret" })).await;
    let release = as_owner(
        app,
        &key,
        "release_create",
        json!({ "project": "BET", "version": "1.0" }),
    )
    .await;

    [
        json!([{ "type": "goals", "epic_ids": [epic["epic"]["epic_id"]] }]),
        json!([{ "type": "releases", "release_ids": [release["release"]["release_id"]] }]),
        json!([{ "type": "pull_requests", "pull_request_ids": [pull_request_id] }]),
        json!([{ "type": "list", "heading": "Now", "items": [{ "text": "Secret", "link": "issue:BET-1" }] }]),
    ]
}

// An Overview is closed to other workspaces and to connections limited to some projects.
// GIVEN acme with an agent chosen for the workspace, connections of it and of the owner limited to one project,
// and Bob of another workspace
// WHEN the limited connections and Bob ask for the workspace page, and acme's agent names an epic, a release,
// an issue and a pull request of Bob's workspace
// THEN every call is refused and Bob gets 404
#[laravel::test]
async fn an_overview_is_closed_to_other_workspaces_and_projects(app: Application) {
    let acme = acme(&app).await;
    let den_only = Some(vec![id_of(&acme.project, "project_id")]);
    let limited_agent = a_key(&acme.workspace, &acme.agent, den_only.clone()).await;
    let limited_owner = a_key(&acme.workspace, &acme.owner, den_only).await;
    set_up(&app, OVERVIEW, &acme.owner, &acme.agent).await;

    for (name, arguments) in [("overview_get", json!({})), ("overview_write", page_of(json!([])))] {
        let refused = tool(&app, &limited_agent, name, arguments).await;
        assert_eq!(failure_text(&refused), "Not found.", "{name}");
    }
    app.get(OVERVIEW).token(&limited_owner).await.assert_not_found();
    app.put(OVERVIEW)
        .token(&limited_owner)
        .json(writer(&acme.agent))
        .await
        .assert_not_found();

    let bob = a_user("bob@example.com").await;
    let beta = a_workspace(&bob, "beta").await;
    app.get(OVERVIEW).acting_as(&bob).await.assert_not_found();
    app.put(OVERVIEW)
        .json(writer(&acme.agent))
        .acting_as(&bob)
        .await
        .assert_not_found();

    for blocks in blocks_naming_things_of_beta(&app, &beta, &bob).await {
        let refused = tool(&app, &acme.agent_key, "overview_write", page_of(blocks)).await;
        assert!(failure_text(&refused).starts_with("blocks: "), "{refused}");
    }
}
