#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[path = "common/mcp.rs"]
mod mcp;

use app::actions::connections::create_api_key;
use app::models::{Issue, User, UserKind};
use http::{a_project, an_api_key, an_issue, issue_url};
use laravel::model::create;
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace, join};
use serde_json::Value;

const WRITE_TOOLS: [&str; 2] = ["memory_record", "memory_forget"];
const MEMORY_TEXT_LIMIT: usize = 2000;

async fn record(app: &Application, token: &str, arguments: Value) -> Value {
    tool(app, token, "memory_record", arguments).await
}

async fn texts(app: &Application, token: &str, arguments: Value) -> Vec<String> {
    let listed = tool(app, token, "memory_list", arguments).await;

    listed["structuredContent"]["memories"]
        .as_array()
        .expect("a list")
        .iter()
        .map(|memory| memory["text"].as_str().expect("a text").to_owned())
        .collect()
}

// AC-9
// GIVEN project DEN
// WHEN I call memory_record {kind: "decision", text: "Use Postgres.", source_issue: "DEN-1"}, then memory_record {…, text: "Use Postgres 18.", supersedes: <first>}, then the same supersedes again
// THEN memory_list lists only "Use Postgres 18."; memory_list {include_superseded: true} lists both, the first with superseded_by
// AND the third call is "supersedes_memory_id: This memory was already replaced."
// AND kind "idea" is "kind must be decision, constraint, user, metric, risk or question."; text of 2,001 chars names text; two sources is "Give one source at most."
#[laravel::test]
async fn memories_are_recorded_and_superseded(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;

    let first = record(
        &app,
        &token,
        json!({ "project": "DEN", "kind": "decision", "text": "Use Postgres.", "source_issue": "DEN-1" }),
    )
    .await;
    let first = &first["structuredContent"]["memory"];
    assert_eq!(first["source"]["key"], "DEN-1");
    assert_eq!(first["author"]["user_id"], owner.id.to_string());
    let first_id = first["memory_id"].as_str().expect("an id").to_owned();

    let second = record(
        &app,
        &token,
        json!({ "project": "DEN", "kind": "decision", "text": "Use Postgres 18.", "supersedes": first_id }),
    )
    .await;
    assert_eq!(second["structuredContent"]["memory"]["text"], "Use Postgres 18.");

    let again = record(
        &app,
        &token,
        json!({ "project": "DEN", "kind": "decision", "text": "Use Postgres 19.", "supersedes": first_id }),
    )
    .await;
    assert_eq!(
        failure_text(&again),
        "supersedes_memory_id: This memory was already replaced."
    );

    assert_eq!(
        texts(&app, &token, json!({ "project": "DEN" })).await,
        ["Use Postgres 18."]
    );
    let all = tool(
        &app,
        &token,
        "memory_list",
        json!({ "project": "DEN", "include_superseded": true }),
    )
    .await;
    let all = all["structuredContent"]["memories"].as_array().expect("a list");
    assert_eq!(all.len(), 2);
    let replaced = all
        .iter()
        .find(|memory| memory["text"] == "Use Postgres.")
        .expect("the first");
    assert_eq!(
        replaced["superseded_by"],
        second["structuredContent"]["memory"]["memory_id"]
    );

    let idea = record(&app, &token, json!({ "project": "DEN", "kind": "idea", "text": "x" })).await;
    assert_eq!(
        failure_text(&idea),
        "kind must be decision, constraint, user, metric, risk or question."
    );
    let long = record(
        &app,
        &token,
        json!({ "project": "DEN", "kind": "risk", "text": "x".repeat(MEMORY_TEXT_LIMIT + 1) }),
    )
    .await;
    assert!(failure_text(&long).starts_with("text:"), "{long}");
    let two_sources = record(
        &app,
        &token,
        json!({
            "project": "DEN",
            "kind": "risk",
            "text": "Two",
            "source_issue": "DEN-1",
            "source_epic_id": "0193a000-0000-7000-8000-000000000000"
        }),
    )
    .await;
    assert!(
        failure_text(&two_sources).contains("Give one source at most."),
        "{two_sources}"
    );
}

// AC-10
// GIVEN pinned decision A, constraint B, question C
// WHEN I call memory_list {pinned_only: true}, {kind: "constraint"}, {query: "post"}
// THEN I get A; B; the memories whose text contains "post", case-insensitive
#[laravel::test]
async fn memories_filter_by_kind_pin_and_text(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for (kind, text, pinned) in [
        ("decision", "Use Postgres", true),
        ("constraint", "No second database", false),
        ("question", "Do we need a POST hook?", false),
    ] {
        record(
            &app,
            &token,
            json!({ "project": "DEN", "kind": kind, "text": text, "pinned": pinned }),
        )
        .await;
    }

    assert_eq!(
        texts(&app, &token, json!({ "project": "DEN", "pinned_only": true })).await,
        ["Use Postgres"]
    );
    assert_eq!(
        texts(&app, &token, json!({ "project": "DEN", "kind": "constraint" })).await,
        ["No second database"]
    );
    let by_text = texts(&app, &token, json!({ "project": "DEN", "query": "post" })).await;
    assert_eq!(by_text, ["Use Postgres", "Do we need a POST hook?"]);
    let unknown = tool(&app, &token, "memory_list", json!({ "project": "DEN", "kind": "idea" })).await;
    assert_eq!(
        failure_text(&unknown),
        "kind must be decision, constraint, user, metric, risk or question."
    );
}

// AC-6
// GIVEN a memory in "acme", and a write key of "other"
// WHEN that key calls memory_record {project: "PAY"}, memory_list {project: "PAY"}, and memory_record in its own project superseding the acme memory or citing an acme issue
// THEN each is a tool error and nothing in "acme" changed
#[laravel::test]
async fn another_workspaces_memory_is_not_found(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let acme = a_project(&app, "acme", &owner, "PAY").await;
    an_issue(&app, "acme", &acme, &owner, "First").await;
    let acme_token = an_api_key(&app, &owner, "write").await;
    let memory = record(
        &app,
        &acme_token,
        json!({ "project": "PAY", "kind": "decision", "text": "Ours" }),
    )
    .await;
    let memory_id = memory["structuredContent"]["memory"]["memory_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    a_project(&app, "other", &stranger, "WEB").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let other_token = created["token"].as_str().expect("a token");

    let recorded = record(
        &app,
        other_token,
        json!({ "project": "PAY", "kind": "risk", "text": "Theirs" }),
    )
    .await;
    assert_eq!(failure_text(&recorded), "Unknown project 'PAY'.");
    let listed = tool(&app, other_token, "memory_list", json!({ "project": "PAY" })).await;
    assert_eq!(failure_text(&listed), "Unknown project 'PAY'.");
    let superseding = record(
        &app,
        other_token,
        json!({ "project": "WEB", "kind": "risk", "text": "Theirs", "supersedes": memory_id }),
    )
    .await;
    assert_eq!(
        failure_text(&superseding),
        "supersedes_memory_id: This memory does not belong to the project."
    );
    let sourced = record(
        &app,
        other_token,
        json!({ "project": "WEB", "kind": "risk", "text": "Theirs", "source_issue": "PAY-1" }),
    )
    .await;
    assert_eq!(failure_text(&sourced), "Not found.");

    app.assert_database_count("agent_memories", 1).await;
    assert_eq!(texts(&app, &acme_token, json!({ "project": "PAY" })).await, ["Ours"]);
}

// AC-7
// GIVEN a read key
// WHEN it lists tools and calls memory_record
// THEN memory_list is listed, memory_record is not, and the call is "This key is read-only."
#[laravel::test]
async fn a_read_key_gets_no_memory_writes(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "read").await;

    let listed = rpc(&app, &token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = record(&app, &token, json!({ "project": "DEN", "kind": "risk", "text": "x" })).await;

    let names = tool_names(&listed);
    assert!(names.contains(&"memory_list"));
    assert!(names.iter().all(|name| !WRITE_TOOLS.contains(name)));
    assert_eq!(failure_text(&refused), "This key is read-only.");
    assert!(texts(&app, &token, json!({ "project": "DEN" })).await.is_empty());
    app.assert_database_count("agent_memories", 0).await;
}

// AC-8
// GIVEN agent Builder, a member of "acme", with a write key made by create_api_key for Builder
// WHEN it calls memory_record
// THEN the memory's author is Builder
// AND issue_create {epic} and relation_add make Builder the reporter and the activity actor, and assignee "me" is "assignee_id: Choose a person."
#[laravel::test]
async fn an_agent_works_as_itself(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let epic: Value = app
        .post(format!(
            "/api/workspaces/acme/projects/{}/epics",
            project["project_id"].as_str().expect("a project id")
        ))
        .json(json!({ "title": "Plan", "hue": "blue" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let agent = create!(User {
        name: "Builder",
        email: "builder@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&workspace, &agent, "member").await;
    let (_, token) = create_api_key(workspace.id, agent.id, "runner", "write", None, None)
        .await
        .expect("a key");

    let memory = record(
        &app,
        &token,
        json!({ "project": "DEN", "kind": "risk", "text": "Flaky" }),
    )
    .await;

    let author = &memory["structuredContent"]["memory"]["author"];
    assert_eq!(author["user_id"], agent.id.to_string());
    assert_eq!(author["name"], "Builder");

    for title in ["First", "Second"] {
        tool(
            &app,
            &token,
            "issue_create",
            json!({ "project": "DEN", "title": title, "type": "task", "epic": epic["epic_id"] }),
        )
        .await;
    }
    tool(
        &app,
        &token,
        "relation_add",
        json!({ "key": "DEN-2", "kind": "blocked_by", "other": "DEN-1" }),
    )
    .await;
    let rejected = tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "Mine", "type": "task", "assignee": "me" }),
    )
    .await;

    let second = Issue::first_where(Issue::number.eq(2))
        .await
        .expect("a query")
        .expect("an issue");
    let feed: Value = app
        .get(format!(
            "{}/activity",
            issue_url("acme", &project, &json!({ "issue_id": second.id }))
        ))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(second.reporter_id, agent.id);
    let actors: Vec<&str> = feed
        .as_array()
        .expect("a feed")
        .iter()
        .map(|row| row["actor_id"].as_str().expect("an actor"))
        .collect();
    assert!(!actors.is_empty());
    assert!(actors.iter().all(|actor| *actor == agent.id.to_string()), "{actors:?}");
    assert_eq!(failure_text(&rejected), "assignee_id: Choose a person.");
}

// AC-10
// GIVEN a memory in "acme" and a write key of "other"
// WHEN the acme key calls memory_forget, and the other key calls memory_forget with that id or an unknown id
// THEN the acme call removes the memory; the other calls are "Not found." and change nothing
// AND a read key calling memory_forget gets "This key is read-only."
#[laravel::test]
async fn a_memory_is_forgotten_only_by_its_workspace(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "PAY").await;
    let token = an_api_key(&app, &owner, "write").await;
    let read_token = an_api_key(&app, &owner, "read").await;
    let memory = record(
        &app,
        &token,
        json!({ "project": "PAY", "kind": "decision", "text": "Ours" }),
    )
    .await;
    let memory_id = memory["structuredContent"]["memory"]["memory_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let created: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();
    let other_token = created["token"].as_str().expect("a token");

    let foreign = tool(&app, other_token, "memory_forget", json!({ "memory_id": memory_id })).await;
    let unknown = tool(
        &app,
        other_token,
        "memory_forget",
        json!({ "memory_id": "00000000-0000-0000-0000-000000000000" }),
    )
    .await;
    let refused = tool(&app, &read_token, "memory_forget", json!({ "memory_id": memory_id })).await;

    assert_eq!(failure_text(&foreign), "Not found.");
    assert_eq!(failure_text(&unknown), "Not found.");
    assert_eq!(failure_text(&refused), "This key is read-only.");
    app.assert_database_count("agent_memories", 1).await;

    tool(&app, &token, "memory_forget", json!({ "memory_id": memory_id })).await;

    app.assert_database_count("agent_memories", 0).await;
}

// GIVEN five memories, the third one pinned
// WHEN I page through memory_list two at a time
// THEN the pinned memory comes first, then the rest newest first, no memory repeats, and the last next_cursor is null
#[laravel::test]
async fn memory_list_pages_with_a_cursor(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;
    for (number, pinned) in [(1, false), (2, false), (3, true), (4, false), (5, false)] {
        record(
            &app,
            &token,
            json!({ "project": "DEN", "kind": "decision", "text": format!("Memory {number}"), "pinned": pinned }),
        )
        .await;
    }

    let mut pages = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let reply = tool(
            &app,
            &token,
            "memory_list",
            json!({ "project": "DEN", "limit": 2, "cursor": cursor }),
        )
        .await;
        let page: Vec<&str> = reply["structuredContent"]["memories"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|memory| memory["text"].as_str().expect("a text"))
            .collect();
        pages.push(page.into_iter().map(str::to_owned).collect::<Vec<_>>());
        cursor = reply["structuredContent"]["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }

    assert_eq!(
        pages,
        vec![
            vec!["Memory 3", "Memory 5"],
            vec!["Memory 4", "Memory 2"],
            vec!["Memory 1"]
        ]
    );
}
