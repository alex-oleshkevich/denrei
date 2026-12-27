use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::{SessionEntry, SessionEntryKind, User};
use http::{a_project, an_api_key};
use laravel::db;
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use mcp::tool;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const PLANS: &str = "/api/workspaces/acme/plans";

struct Chat {
    app: Application,
    owner: User,
    token: String,
    plan_url: String,
    plan_id: String,
    prompt_id: Uuid,
}

fn rows<'a>(value: &'a Value, field: &str) -> &'a [Value] {
    value[field].as_array().expect("a list")
}

fn titles<'a>(value: &'a Value, field: &str) -> Vec<&'a str> {
    let mut titles: Vec<&str> = rows(value, field)
        .iter()
        .filter_map(|row| row["title"].as_str())
        .collect();
    titles.sort_unstable();

    titles
}

/// A plan with a chat whose agent, the holder of the key, is answering a prompt.
async fn a_chat(app: Application) -> Chat {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let token = an_api_key(&app, &owner, "write").await;
    let plan: Value = app
        .post(PLANS)
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let plan_id = plan["plan_id"].as_str().expect("an id").to_owned();
    let (session_id, plan_uuid): (Uuid, Uuid) = (uuid(), plan_id.parse().expect("an id"));
    let (workspace_id, owner_id) = (workspace.id, owner.id);
    db::query!(
        "INSERT INTO agent_sessions (id, workspace_id, agent_id, plan_id, started_by_id, title, status, last_activity_at, started_at) \
         VALUES ({session_id}, {workspace_id}, {owner_id}, {plan_uuid}, {owner_id}, 'Chat', 'running', now(), now())"
    )
    .statement()
    .await
    .expect("a session");
    let prompt = create!(SessionEntry {
        workspace_id,
        session_id,
        kind: SessionEntryKind::Prompt,
        author_id: owner_id,
        body: json!({ "text": "Plan it" }),
        sent_at: laravel::now(),
    })
    .await
    .expect("a prompt");

    Chat {
        app,
        owner,
        token,
        plan_url: format!("{PLANS}/{plan_id}"),
        plan_id,
        prompt_id: prompt.id,
    }
}

impl Chat {
    async fn agent(&self, name: &str, mut arguments: Value) -> Value {
        arguments["plan"] = json!(self.plan_id);
        let result = tool(&self.app, &self.token, name, arguments).await;
        assert!(result["isError"] != true, "{result}");

        result["structuredContent"].clone()
    }

    async fn read(&self, path: &str) -> Value {
        self.app
            .get(format!("{}{path}", self.plan_url))
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json()
    }

    fn undo_url(&self) -> String {
        format!("{}/replies/{}/undo", self.plan_url, self.prompt_id)
    }

    async fn undo(&self) -> Value {
        self.app
            .post(self.undo_url())
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json()
    }
}

// Undo takes back what one reply changed, added and removed.
// GIVEN an epic with an issue, and two shapes joined by an arrow, that a person has
// WHEN the agent's reply renames the issue, adds an issue and removes a shape, and the person undoes it
// THEN the issue has its old title and the added issue is gone
// AND the shape and its arrow are back
// AND the reply offers no undo any more
#[laravel::test]
async fn undo_takes_back_what_a_reply_edited_added_and_removed(app: Application) {
    let chat = a_chat(app).await;
    let (epic, issue, tap, send, arrow) = (uuid(), uuid(), uuid(), uuid(), uuid());
    for item in [
        json!({ "kind": "epic", "plan_item_id": epic, "title": "Offline" }),
        json!({ "kind": "issue", "plan_item_id": issue, "title": "Keep an action", "epic_item_id": epic }),
    ] {
        chat.app
            .post(format!("{}/items", chat.plan_url))
            .json(item)
            .acting_as(&chat.owner)
            .await
            .assert_ok();
    }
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
    let undone = chat.undo().await;

    assert_eq!(offered, json!([chat.prompt_id]));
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
        .post(chat.undo_url())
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
    chat.app
        .patch(format!("{}/items/{epic}", chat.plan_url))
        .json(json!({ "title": "Work offline" }))
        .acting_as(&chat.owner)
        .await
        .assert_ok();

    let undone = chat.undo().await;

    assert_eq!(undone["kept"], json!(["Work offline"]));
    assert_eq!(titles(&chat.read("").await, "epics"), ["Work offline"]);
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

    for url in [chat.undo_url(), chat.undo_url().replace("/acme/", "/other/")] {
        chat.app.post(url).acting_as(&stranger).await.assert_not_found();
    }

    assert_eq!(titles(&chat.read("").await, "epics"), ["Offline"]);
}
