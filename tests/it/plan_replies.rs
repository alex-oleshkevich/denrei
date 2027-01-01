use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::actions::connections::{SECRET_LENGTH, TokenKind, format_token, hash_secret};
use app::actions::oauth::RUNNER_CLIENT_ID;
use app::jobs::assistant::RunAssistant;
use app::models::{Connection, Epic, Issue, SessionEntry, SessionEntryKind, User, Workspace};
use axum::routing::post;
use axum::{Json, Router};
use http::{a_project, an_api_key, app_allowing_private_urls};
use laravel::db;
use laravel::model::create;
use laravel::queue;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use mcp::tool;
use roster::{a_user, a_workspace, an_agent};
use serde_json::{Value, json};
use tokio::net::TcpListener;

const PLANS: &str = "/api/workspaces/acme/plans";
const LARGE_PLAN_ROWS: i32 = 21;
const LARGE_PLAN_ROW_BYTES: i32 = 210_000;

struct Chat {
    app: Application,
    owner: User,
    workspace_id: Uuid,
    project_id: String,
    session_id: Uuid,
    /// Of the runner whose agent has the chat.
    token: String,
    plan_url: String,
    plan_id: String,
}

#[laravel::test(app = app_allowing_private_urls)]
async fn a_large_plan_is_refused_before_a_recorded_write(app: Application) {
    let chat = a_chat(app).await;
    let workspace_id = chat.workspace_id;
    let plan_id: Uuid = chat.plan_id.parse().expect("plan id");
    db::query!("INSERT INTO plan_items (id, workspace_id, plan_id, kind, body, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, {plan_id}, 'fact', jsonb_build_object('text', repeat('x', {LARGE_PLAN_ROW_BYTES})), now(), now() FROM generate_series(1, {LARGE_PLAN_ROWS})")
        .statement().await.expect("large plan");
    let result = tool(
        &chat.app,
        &chat.token,
        "plan_write",
        json!({"plan":chat.plan_id, "title":"Changed"}),
    )
    .await;
    assert_eq!(result["isError"], true, "{result}");
    let title = db::query!("SELECT title FROM plans WHERE id = {plan_id}")
        .scalar::<String>()
        .await
        .expect("title");
    assert_ne!(title.as_deref(), Some("Changed"));
}

fn rows<'a>(value: &'a Value, field: &str) -> &'a [Value] {
    value[field].as_array().expect("a list")
}

fn text(value: &Value) -> String {
    value.as_str().expect("a text").to_owned()
}

fn titles<'a>(value: &'a Value, field: &str) -> Vec<&'a str> {
    let mut titles: Vec<&str> = rows(value, field)
        .iter()
        .filter_map(|row| row["title"].as_str())
        .collect();
    titles.sort_unstable();

    titles
}

async fn a_runner_token(workspace: &Workspace, agent: &User, owner: &User) -> String {
    let secret = laravel::str::random(SECRET_LENGTH);
    let connection = create!(Connection {
        id: laravel::str::uuid7(),
        workspace_id: workspace.id,
        user_id: agent.id,
        client_id: RUNNER_CLIENT_ID,
        scope: "write",
        granted_by: Some(owner.id),
        secret_hash: hash_secret("refresh"),
        access_token_hash: hash_secret(&secret),
        access_expires_at: laravel::now().plus(1.hours()).timestamp(),
        expires_at: laravel::now().plus(30.days()).timestamp(),
    })
    .await
    .expect("a connection");

    format_token(TokenKind::Access, connection.id, &secret)
}

/// A plan with a chat whose agent, on a runner, is answering a prompt.
async fn a_chat(app: Application) -> Chat {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let agent = an_agent(&workspace, "Builder").await;
    let token = a_runner_token(&workspace, &agent, &owner).await;
    let plan: Value = app
        .post(PLANS)
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let plan_id = text(&plan["plan_id"]);
    let (session_id, plan_uuid): (Uuid, Uuid) = (uuid(), plan_id.parse().expect("an id"));
    let (workspace_id, owner_id, agent_id) = (workspace.id, owner.id, agent.id);
    db::query!(
        "INSERT INTO agent_sessions (id, workspace_id, agent_id, plan_id, started_by_id, title, status, last_activity_at, started_at) \
         VALUES ({session_id}, {workspace_id}, {agent_id}, {plan_uuid}, {owner_id}, 'Chat', 'idle', now(), now())"
    )
    .statement()
    .await
    .expect("a session");
    let chat = Chat {
        app,
        owner,
        workspace_id,
        project_id: text(&project["project_id"]),
        session_id,
        token,
        plan_url: format!("{PLANS}/{plan_id}"),
        plan_id,
    };
    chat.ask().await;

    chat
}

impl Chat {
    /// Sends the next prompt, which the agent starts to answer.
    async fn ask(&self) -> Uuid {
        let prompt = create!(SessionEntry {
            workspace_id: self.workspace_id,
            session_id: self.session_id,
            kind: SessionEntryKind::Prompt,
            author_id: self.owner.id,
            body: json!({ "text": "Plan it" }),
            sent_at: laravel::now(),
        })
        .await
        .expect("a prompt");
        self.set_status("running").await;

        prompt.id
    }

    async fn set_status(&self, status: &str) {
        let session_id = self.session_id;
        db::query!("UPDATE agent_sessions SET status = {status} WHERE id = {session_id}")
            .statement()
            .await
            .expect("a status");
    }

    async fn call(&self, token: &str, name: &str, mut arguments: Value) -> Value {
        if arguments.get("mockup").is_none() {
            arguments["plan"] = json!(self.plan_id);
        }
        let result = tool(&self.app, token, name, arguments).await;
        assert!(result["isError"] != true, "{result}");

        result["structuredContent"].clone()
    }

    async fn agent(&self, name: &str, arguments: Value) -> Value {
        self.call(&self.token, name, arguments).await
    }

    async fn read(&self, path: &str) -> Value {
        self.app
            .get(format!("{}{path}", self.plan_url))
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json()
    }

    /// Adds an epic with the given issues as a person.
    async fn a_draft(&self, issues: &[(Uuid, &str)]) -> Uuid {
        let epic = uuid();
        let mut items = vec![json!({ "kind": "epic", "plan_item_id": epic, "title": "Offline" })];
        items.extend(
            issues.iter().map(
                |(id, title)| json!({ "kind": "issue", "plan_item_id": id, "title": title, "epic_item_id": epic }),
            ),
        );
        for item in items {
            self.app
                .post(format!("{}/items", self.plan_url))
                .json(item)
                .acting_as(&self.owner)
                .await
                .assert_ok();
        }

        epic
    }

    async fn change(&self, item_id: impl std::fmt::Display, change: Value) {
        self.app
            .patch(format!("{}/items/{item_id}", self.plan_url))
            .json(change)
            .acting_as(&self.owner)
            .await
            .assert_ok();
    }

    fn undo_url(&self, change: &Value) -> String {
        format!("{}/replies/{}/undo", self.plan_url, text(&change["change_id"]))
    }

    async fn undo_change(&self, change: &Value) -> Value {
        self.app
            .post(self.undo_url(change))
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json()
    }

    /// Undoes the newest reply once the agent is done.
    async fn undo(&self) -> Value {
        self.set_status("idle").await;

        self.undo_change(&self.read("/replies").await[0]).await
    }
}

// Undo takes back what one reply changed, added and removed.
// GIVEN an epic with an issue, and two shapes joined by an arrow, that a person has
// WHEN the agent's reply renames the issue, adds an issue and removes a shape, and the person undoes it
// THEN it is refused while the agent still works on the reply
// AND afterwards the issue has its old title and the added issue is gone
// AND the shape and its arrow are back
// AND the reply offers no undo any more
#[laravel::test]
async fn undo_takes_back_what_a_reply_edited_added_and_removed(app: Application) {
    let chat = a_chat(app).await;
    let (issue, tap, send, arrow) = (uuid(), uuid(), uuid(), uuid());
    let epic = chat.a_draft(&[(issue, "Keep an action")]).await;
    let placed = |id, kind, x: f64| json!({ "plan_item_id": id, "kind": kind, "body": {}, "x": x, "y": 0.0, "w": 100.0, "h": 80.0, "z": 1.0 });
    let mut link = placed(arrow, "arrow", 0.0);
    link["from_id"] = json!(tap);
    link["to_id"] = json!(send);
    chat.app
        .patch(format!("{}/board", chat.plan_url))
        .json(json!({ "upsert": [placed(tap, "shape", 0.0), placed(send, "shape", 200.0), link], "remove": [] }))
        .acting_as(&chat.owner)
        .await
        .assert_successful();

    chat.agent(
        "plan_write",
        json!({ "issues": [
            { "id": issue, "title": "Save an action" },
            { "id": "new", "epic": epic, "title": "Show the queue" },
        ] }),
    )
    .await;
    chat.agent("plan_draw", json!({ "remove": [tap] })).await;
    let offered = chat.read("/replies").await;
    chat.app
        .post(chat.undo_url(&offered[0]))
        .acting_as(&chat.owner)
        .await
        .assert_status(409);
    let undone = chat.undo().await;

    assert_eq!(offered.as_array().expect("replies").len(), 1);
    assert_eq!(offered[0]["agent"]["name"], "Builder");
    assert_eq!(undone["has_kept_changes"], false);
    let plan = chat.read("").await;
    assert_eq!(titles(&plan, "issues"), ["Keep an action"]);
    let board = chat.read("/board").await;
    let ids: Vec<&Value> = board
        .as_array()
        .expect("items")
        .iter()
        .map(|item| &item["plan_item_id"])
        .collect();
    assert_eq!(ids.len(), 3, "{board}");
    assert!(ids.contains(&&json!(tap)) && ids.contains(&&json!(arrow)));
    assert_eq!(chat.read("/replies").await, json!([]));
    chat.app
        .post(chat.undo_url(&offered[0]))
        .acting_as(&chat.owner)
        .await
        .assert_not_found();
}

// What a person changed after the reply stays.
// GIVEN an epic that the agent's reply added and described
// WHEN a person renames it and then undoes the reply
// THEN the epic is still there with the person's title
// AND the reply says that it was kept
#[laravel::test]
async fn undo_keeps_what_a_person_changed_later(app: Application) {
    let chat = a_chat(app).await;
    let written = chat
        .agent("plan_write", json!({ "epics": [{ "id": "e", "title": "Offline" }] }))
        .await;
    let epic = written["ids"]["e"].as_str().expect("an id");
    chat.change(epic, json!({ "title": "Work offline" })).await;

    let undone = chat.undo().await;

    assert_eq!(undone["kept"], json!(["Work offline"]));
    assert_eq!(titles(&chat.read("").await, "epics"), ["Work offline"]);
}

// What a person changed between two calls of one reply is theirs.
// GIVEN an epic and an issue that the agent's reply added
// WHEN a person renames the issue, the agent adds criteria to it, and the person undoes the reply
// THEN the issue and its epic are still there, with the person's title and without the criteria
// AND the reply says that it was kept
#[laravel::test]
async fn undo_keeps_what_a_person_changed_between_two_calls(app: Application) {
    let chat = a_chat(app).await;
    let written = chat
        .agent(
            "plan_write",
            json!({ "epics": [{ "id": "e", "title": "Offline" }], "issues": [{ "id": "i", "epic": "e", "title": "Queue" }] }),
        )
        .await;
    let issue = text(&written["ids"]["i"]);
    chat.change(&issue, json!({ "title": "Keep an action" })).await;
    chat.agent(
        "plan_write",
        json!({ "issues": [{ "id": issue, "criteria": ["It is sent."] }] }),
    )
    .await;

    let undone = chat.undo().await;

    let plan = chat.read("").await;
    assert_eq!(titles(&plan, "issues"), ["Keep an action"]);
    assert_eq!(plan["issues"][0]["criteria"], json!([]));
    assert!(rows(&undone, "kept").contains(&json!("Keep an action")), "{undone}");
}

// Two undos in the wrong order leave nothing of either reply.
// GIVEN a reply that renames an issue and adds a sticky, and a second reply that renames it again and removes the sticky
// WHEN the person undoes the first and then the second
// THEN the issue has the title from before both, and the board is empty
#[laravel::test]
async fn undoing_the_older_reply_first_brings_nothing_back(app: Application) {
    let chat = a_chat(app).await;
    let issue = uuid();
    chat.a_draft(&[(issue, "Keep an action")]).await;
    chat.agent("plan_write", json!({ "issues": [{ "id": issue, "title": "Queue" }] }))
        .await;
    let drawn = chat
        .agent(
            "plan_draw",
            json!({ "items": [{ "id": "note", "kind": "sticky", "text": "Later" }] }),
        )
        .await;
    chat.ask().await;
    chat.agent(
        "plan_write",
        json!({ "issues": [{ "id": issue, "title": "Queue of actions" }] }),
    )
    .await;
    chat.agent("plan_draw", json!({ "remove": [drawn["ids"]["note"]] }))
        .await;
    chat.set_status("idle").await;
    let offered = chat.read("/replies").await;

    chat.undo_change(&offered[1]).await;
    chat.undo_change(&offered[0]).await;

    assert_eq!(titles(&chat.read("").await, "issues"), ["Keep an action"]);
    let board = chat.read("/board").await;
    assert!(
        !board
            .as_array()
            .expect("items")
            .iter()
            .any(|item| item["kind"] == "sticky"),
        "{board}"
    );
}

// Undo brings back no blocker that a normal edit refuses, and still takes back the rest.
// GIVEN issue "Save" that blocks "Show"
// WHEN the agent removes that blocker and renames "Save", a person lets "Show" block "Save", and undoes the reply
// THEN "Save" has its old title and still waits for "Show"
// AND the blocker that did not come back is named
#[laravel::test]
async fn undo_restores_no_circle_of_blockers(app: Application) {
    let chat = a_chat(app).await;
    let (save, show) = (uuid(), uuid());
    chat.a_draft(&[(save, "Save"), (show, "Show")]).await;
    chat.change(show, json!({ "blocked_by": [save] })).await;
    chat.agent(
        "plan_write",
        json!({ "issues": [{ "id": show, "blocked_by": [] }, { "id": save, "title": "Store" }] }),
    )
    .await;
    chat.change(save, json!({ "blocked_by": [show] })).await;

    let undone = chat.undo().await;

    let plan = chat.read("").await;
    assert_eq!(titles(&plan, "issues"), ["Save", "Show"]);
    for issue in rows(&plan, "issues") {
        let blockers = if issue["title"] == "Save" {
            json!([show])
        } else {
            json!([])
        };
        assert_eq!(issue["blocked_by"], blockers);
    }
    assert_eq!(undone["kept"], json!(["Show"]));
}

// Undo of a reply never takes apart what Create made.
// GIVEN an epic and an issue that the agent's reply added
// WHEN a person presses Create and then undoes the reply
// THEN the plan still has both, linked to the real epic and issue
#[laravel::test]
async fn undo_leaves_what_create_made(app: Application) {
    let chat = a_chat(app).await;
    chat.agent(
        "plan_write",
        json!({ "epics": [{ "id": "e", "title": "Offline" }], "issues": [{ "id": "i", "epic": "e", "title": "Queue" }] }),
    )
    .await;
    chat.app
        .post(format!("{}/create", chat.plan_url))
        .json(json!({ "project_id": chat.project_id }))
        .acting_as(&chat.owner)
        .await
        .assert_ok();

    let undone = chat.undo().await;

    assert_eq!(undone["has_kept_created"], true);
    let plan = chat.read("").await;
    assert!(plan["issues"][0]["issue"]["key"].is_string(), "{plan}");
    assert!(plan["epics"][0]["epic"]["epic_id"].is_string(), "{plan}");
}

// A part that a person put in the agent's container stays, and the rest of the screen still goes back.
// GIVEN a screen with a button
// WHEN the agent's reply changes the button and adds a stack, a person adds a text in the stack, and undoes the reply
// THEN the button has its old look
// AND the stack and the text are still there
#[laravel::test]
async fn undo_keeps_the_container_of_a_persons_part(app: Application) {
    let chat = a_chat(app).await;
    let part = |kind: &str, parent: Option<&str>| json!({ "type": kind, "place": { "parent": parent, "slot": "children", "order": 1 }, "props": {} });
    let terminal = an_api_key(&chat.app, &chat.owner, "write").await;
    let screen = chat
        .call(
            &terminal,
            "mockup_write",
            json!({ "name": "Queue", "parts": { "retry": part("Button", None) } }),
        )
        .await;
    let mockup = text(&screen["key"]);
    chat.agent(
        "mockup_write",
        json!({ "mockup": mockup, "edits": [
            { "op": "set", "part_id": "retry", "props": { "variant": "outline" } },
            { "op": "add", "part_id": "box", "part": part("Stack", None) },
        ] }),
    )
    .await;
    let mockup_url = format!("/api/workspaces/acme/mockups/{mockup}");
    chat.app
        .post(format!("{mockup_url}/edits"))
        .json(json!({ "edits": [{ "op": "add", "part_id": "note", "part": part("Text", Some("box")) }] }))
        .acting_as(&chat.owner)
        .await
        .assert_successful();

    let undone = chat.undo().await;

    let read: Value = chat.app.get(mockup_url).acting_as(&chat.owner).await.assert_ok().json();
    let parts = &read["content"]["parts"];
    assert_eq!(parts["retry"]["props"], json!({}));
    assert!(parts["box"].is_object() && parts["note"].is_object(), "{parts}");
    assert_eq!(undone["has_kept_changes"], true);
}

// A call from a terminal is no part of the chat's reply, also while the chat runs.
// GIVEN a reply of the chat that added an epic
// WHEN a terminal adds another epic, and the person undoes the terminal's change
// THEN it is a change of its own, without a prompt
// AND only the epic of the chat is left
#[laravel::test]
async fn a_terminal_call_is_a_change_of_its_own(app: Application) {
    let chat = a_chat(app).await;
    let terminal = an_api_key(&chat.app, &chat.owner, "write").await;
    let epic = |title: &str| json!({ "epics": [{ "id": "e", "title": title }] });
    chat.agent("plan_write", epic("Offline")).await;
    chat.call(&terminal, "plan_write", epic("Search")).await;

    let offered = chat.read("/replies").await;
    chat.undo_change(&offered[0]).await;

    assert_eq!(offered[0]["prompt_entry_id"], Value::Null);
    assert!(offered[1]["prompt_entry_id"].is_string(), "{offered}");
    assert_eq!(titles(&chat.read("").await, "epics"), ["Offline"]);
}

// The answers to a round become decisions and reach the agent as one message.
// GIVEN a round of two questions with options that the agent asked in the chat
// WHEN a terminal asks a question of its own with options
// THEN it is refused, because the person would send its words to the agent
// WHEN a person answers a question that reads differently, or ends a round that lacks the newest answer
// THEN the reply is 409 and nothing is sent
// WHEN a person answers the first with words of their own, and ends the round twice with "draft"
// THEN the first is a decision and the second is still an open question
// AND the agent gets one message with the answer, the open question and the request to draft
#[laravel::test]
async fn a_round_of_questions_ends_in_decisions_and_one_message(app: Application) {
    let chat = a_chat(app).await;
    let options = json!([{ "label": "One day", "hint": "Small storage" }, { "label": "A week" }]);
    let question = |id: &str, text: &str| json!({ "id": id, "kind": "question", "text": text, "options": options, "recommended": 1 });
    let written = chat
        .agent(
            "plan_write",
            json!({ "facts": [question("keep", "How long do we keep it?"), question("who", "Who sees it?")] }),
        )
        .await;
    let round_url = format!("{}/round", chat.plan_url);
    let terminal = an_api_key(&chat.app, &chat.owner, "write").await;
    let refused = tool(
        &chat.app,
        &terminal,
        "plan_write",
        json!({ "plan": chat.plan_id, "facts": [question("own", "Which key do we use?")] }),
    )
    .await;
    let asked = chat.read("/round").await;

    let answer_url = format!("{round_url}/{}", text(&written["ids"]["keep"]));
    chat.app
        .post(&answer_url)
        .json(json!({ "answer": "Two days", "question": "Do we keep it?" }))
        .acting_as(&chat.owner)
        .await
        .assert_status(409);
    let answered: Value = chat
        .app
        .post(&answer_url)
        .json(json!({ "answer": "Two days", "question": "How long do we keep it?" }))
        .acting_as(&chat.owner)
        .await
        .assert_ok()
        .json();
    chat.app
        .post(&round_url)
        .json(json!({ "end": "recommended", "questions": asked }))
        .acting_as(&chat.owner)
        .await
        .assert_status(409);
    for _ in 0..2 {
        chat.app
            .post(&round_url)
            .json(json!({ "end": "draft", "questions": answered }))
            .acting_as(&chat.owner)
            .await
            .assert_no_content();
    }

    assert_eq!(refused["isError"], true, "{refused}");
    assert_eq!(asked.as_array().map(Vec::len), Some(2));
    assert_eq!(asked[0]["options"], options);
    assert_eq!(asked[0]["recommended"], 1);
    assert_eq!(answered[0]["answer"], "Two days");
    assert_eq!(chat.read("/round").await, json!([]));
    let facts = chat.read("/facts").await;
    assert_eq!(facts[0]["kind"], "decision");
    assert_eq!(facts[0]["text"], "How long do we keep it? Two days");
    assert_eq!(facts[1]["kind"], "question");
    let sent = SessionEntry::query()
        .filter(SessionEntry::session_id.eq(chat.session_id) & SessionEntry::sent_at.is_null())
        .get()
        .await
        .expect("prompts");
    assert_eq!(sent.len(), 1);
    assert_eq!(
        sent[0].body["text"],
        "My answers:\n- How long do we keep it? Two days\n\nStill open:\n- Who sees it?\n\nThat is enough. Draft the plan now."
    );
}

// Only a person answers and ends a round, because it goes out as their message.
// GIVEN a round that the agent asked
// WHEN the agent answers it and ends it with its own token
// THEN both are 403 and the question stays open
#[laravel::test]
async fn an_agent_does_not_answer_a_round(app: Application) {
    let chat = a_chat(app).await;
    let question = json!({
        "id": "keep", "kind": "question", "text": "Do we keep it?",
        "options": [{ "label": "Yes" }, { "label": "No" }], "recommended": 0,
    });
    let written = chat.agent("plan_write", json!({ "facts": [question] })).await;
    let asked = chat.read("/round").await;
    let round_url = format!("{}/round", chat.plan_url);
    let bearer = format!("Bearer {}", chat.token);

    let requests = [
        (
            format!("{round_url}/{}", text(&written["ids"]["keep"])),
            json!({ "answer": "Yes", "question": "Do we keep it?" }),
        ),
        (round_url, json!({ "end": "recommended", "questions": asked })),
    ];
    for (url, body) in requests {
        chat.app
            .post(url)
            .header("Authorization", &bearer)
            .json(body)
            .await
            .assert_forbidden();
    }

    assert_eq!(chat.read("/round").await, asked);
}

/// What a provider streams when the model calls these tools.
fn a_turn_of_calls(wanted: Vec<(&str, Value)>) -> String {
    let calls: Vec<Value> = wanted
        .into_iter()
        .enumerate()
        .map(|(index, (name, arguments))| {
            json!({ "index": index, "id": format!("call_{index}"), "type": "function",
                "function": { "name": name, "arguments": arguments.to_string() } })
        })
        .collect();
    let event = json!({ "choices": [{ "delta": { "tool_calls": calls } }] });

    format!("data: {event}\n\ndata: [DONE]\n\n")
}

async fn an_assistant_that_writes_plans(app: &Application, owner: &User, plan_ids: &[String], selected: Uuid) -> Value {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let targets = plan_ids.to_vec();
    let handler = move |Json(request): Json<Value>| {
        let targets = targets.clone();
        async move {
            let messages = request["messages"].as_array().expect("messages");
            let last = messages.last().expect("a message");
            if last["role"] == "tool" || text(&last["content"]).ends_with("Describe the second plan") {
                return "data: {\"choices\":[{\"delta\":{\"content\":\"Done\"}}]}\n\ndata: [DONE]\n\n".to_owned();
            }
            assert!(text(&messages[0]["content"]).contains("# Planning a feature with a person"));
            assert!(text(&messages[1]["content"]).starts_with("[This message's id is "));
            assert!(text(&messages[1]["content"]).contains(&selected.to_string()));
            let tools = request["tools"].as_array().expect("tools");
            let is_offered = |name: &str| tools.iter().any(|tool| tool["function"]["name"] == name);
            assert!(is_offered("plan_write") && !is_offered("issue_create") && !is_offered("epic_create"));
            let epics = json!([{ "id": "e", "title": "Offline" }]);
            let mut wanted: Vec<(&str, Value)> = targets
                .iter()
                .map(|plan| ("plan_write", json!({ "plan": plan, "epics": epics })))
                .collect();
            wanted.push((
                "issue_create",
                json!({ "project": "PAY", "title": "Queue", "type": "task" }),
            ));
            wanted.push(("epic_create", json!({ "project": "PAY", "title": "Offline" })));

            a_turn_of_calls(wanted)
        }
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let provider = app
        .post("/api/workspaces/acme/ai-providers")
        .acting_as(owner)
        .json(json!({ "name": "Local", "kind": "openai_compatible", "base_url": base, "api_key": uuid().to_string() }))
        .await
        .assert_created()
        .json();
    app.post("/api/workspaces/acme/agents")
        .acting_as(owner)
        .json(json!({ "name": "Analyst", "provider_id": provider["provider_id"], "model": "analyst" }))
        .await
        .assert_created()
        .json()
}

async fn assert_contextual_plan_replies(
    app: &Application,
    owner: &User,
    workspace_id: Uuid,
    session_id: Uuid,
    plan_ids: &[String],
    selected: Uuid,
) {
    let url = format!("/api/workspaces/acme/sessions/{session_id}");
    app.post(format!("{url}/messages"))
        .json(json!({ "text": "Edit this", "plan_id": plan_ids[1], "plan_item_ids": [selected], "file_ids": [] }))
        .acting_as(owner)
        .await
        .assert_status(202);
    RunAssistant {
        workspace_id,
        session_id,
    }
    .handle()
    .await
    .expect("the refused turn");
    let detail = app.get(&url).acting_as(owner).await.assert_ok().json();
    let error = detail["entries"]
        .as_array()
        .and_then(|entries| entries.last())
        .expect("the failed turn");
    assert_eq!(error["kind"], "error");
    assert!(text(&error["context_error"]).contains("selected board item"));

    app.post(format!("{url}/messages"))
        .json(json!({ "text": "Describe the second plan", "plan_id": plan_ids[1], "file_ids": [] }))
        .acting_as(owner)
        .await
        .assert_status(202);
    RunAssistant {
        workspace_id,
        session_id,
    }
    .handle()
    .await
    .expect("the second plan's reply");
    let detail = app.get(&url).acting_as(owner).await.assert_ok().json();
    let reply = detail["entries"]
        .as_array()
        .and_then(|entries| entries.last())
        .expect("a reply");
    assert_eq!(reply["kind"], "reply");
    let fact = json!({
        "plan_item_id": uuid(), "kind": "decision", "text": "Keep it", "source": {"entry_id": reply["entry_id"]}
    });
    app.post(format!("{PLANS}/{}/facts", plan_ids[0]))
        .json(fact.clone())
        .acting_as(owner)
        .await
        .assert_unprocessable();
    app.post(format!("{PLANS}/{}/facts", plan_ids[1]))
        .json(fact)
        .acting_as(owner)
        .await
        .assert_ok();
}

// An assistant without a runner plans in the chat of its own plan only.
// GIVEN a plan with a selected item, a second plan, and an assistant whose provider calls plan_write on
// both, and then issue_create and epic_create
// WHEN a person starts a chat with it
// THEN it gets the planning guide, the plan tools and the selection
// AND only its own plan has the epic, as a change of that prompt
// AND no real issue or epic exists, and neither tool was offered
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_plans_in_its_own_plan(app: Application) {
    let _queue = queue::fake();
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "PAY").await;
    let mut plan_ids = Vec::new();
    for _ in 0..2 {
        let plan: Value = app
            .post(PLANS)
            .json(json!({}))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        plan_ids.push(text(&plan["plan_id"]));
    }
    let selected = uuid();
    app.patch(format!("{PLANS}/{}/board", plan_ids[0]))
        .json(json!({
            "upsert": [{"plan_item_id": selected, "kind": "shape", "body": {}, "x": 0.0, "y": 0.0, "w": 100.0, "h": 80.0, "z": 1.0}],
            "remove": [],
        }))
        .acting_as(&owner)
        .await
        .assert_successful();
    let agent = an_assistant_that_writes_plans(&app, &owner, &plan_ids, selected).await;

    let started = app
        .post(format!("{PLANS}/{}/session", plan_ids[0]))
        .json(json!({ "text": "Draft it", "agent_id": agent["user_id"], "plan_item_ids": [selected] }))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let session_id = text(&started["session_id"]).parse().expect("a session id");
    RunAssistant {
        workspace_id: workspace.id,
        session_id,
    }
    .handle()
    .await
    .expect("the assistant turn");

    let mut epics = Vec::new();
    for plan_id in &plan_ids {
        let plan: Value = app
            .get(format!("{PLANS}/{plan_id}"))
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        epics.push(rows(&plan, "epics").len());
    }
    let offered: Value = app
        .get(format!("{PLANS}/{}/replies", plan_ids[0]))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(epics, [1, 0]);
    assert_eq!(Issue::query().count().await.expect("a count"), 0);
    assert_eq!(Epic::query().count().await.expect("a count"), 0);
    assert!(offered[0]["prompt_entry_id"].is_string(), "{offered}");

    assert_contextual_plan_replies(&app, &owner, workspace.id, session_id, &plan_ids, selected).await;
}

// Another workspace does not reach a reply.
// GIVEN a reply that changed a plan of workspace acme
// WHEN a member of another workspace asks for its undo, through either workspace
// THEN the reply is 404
// AND the plan keeps the change
#[laravel::test]
async fn a_reply_is_invisible_outside_its_workspace(app: Application) {
    let chat = a_chat(app).await;
    chat.agent("plan_write", json!({ "epics": [{ "id": "e", "title": "Offline" }] }))
        .await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;

    let undo_url = chat.undo_url(&chat.read("/replies").await[0]);
    chat.set_status("idle").await;
    for url in [undo_url.clone(), undo_url.replace("/acme/", "/other/")] {
        chat.app.post(url).acting_as(&stranger).await.assert_not_found();
    }

    assert_eq!(titles(&chat.read("").await, "epics"), ["Offline"]);
}
