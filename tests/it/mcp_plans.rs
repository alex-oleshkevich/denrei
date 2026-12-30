use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::User;
use http::{a_project, an_api_key};
use laravel::str::uuid;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const PLANS: &str = "/api/workspaces/acme/plans";

struct Site {
    app: Application,
    owner: User,
    token: String,
    plan_id: String,
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

fn rows<'a>(value: &'a Value, field: &str) -> &'a [Value] {
    value[field].as_array().expect("a list")
}

fn titled<'a>(rows: &'a [Value], field: &str, wanted: &str) -> &'a Value {
    rows.iter().find(|row| row[field] == wanted).expect("a row")
}

async fn a_site(app: Application) -> Site {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let token = an_api_key(&app, &owner, "write").await;
    let plan: Value = app
        .post(PLANS)
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let plan_id = text(&plan, "plan_id");

    Site {
        app,
        owner,
        token,
        plan_id,
    }
}

impl Site {
    async fn call(&self, name: &str, mut arguments: Value) -> Value {
        if arguments.get("mockup").is_none() {
            arguments["plan"] = json!(self.plan_id);
        }

        tool(&self.app, &self.token, name, arguments).await
    }

    async fn done(&self, name: &str, arguments: Value) -> Value {
        let result = self.call(name, arguments).await;
        assert!(result["isError"] != true, "{result}");

        result["structuredContent"].clone()
    }

    async fn board(&self) -> Vec<Value> {
        let board: Value = self
            .app
            .get(format!("{PLANS}/{}/board", self.plan_id))
            .acting_as(&self.owner)
            .await
            .assert_ok()
            .json();

        board.as_array().expect("items").clone()
    }
}

// What an agent writes and draws is there for the next session.
// GIVEN a plan in PAY
// WHEN the agent writes an epic, two issues and a question, draws a frame with two shapes, and an arrow between the issues
// THEN plan_get returns all of them
// AND the arrow between the issues is a blocker, not an item of the board
#[laravel::test]
async fn plan_get_returns_what_plan_write_and_plan_draw_saved(app: Application) {
    let site = a_site(app).await;

    let written = site
        .done(
            "plan_write",
            json!({
                "title": "Offline deliveries",
                "issues": [
                    { "id": "show", "epic": "offline", "title": "Show the queue", "blocked_by": ["keep"] },
                    { "id": "keep", "epic": "offline", "title": "Keep an action", "criteria": ["It is sent later."] },
                ],
                "epics": [{ "id": "offline", "title": "Offline" }],
                "facts": [{ "id": "q", "kind": "question", "text": "How long do we keep it?" }],
            }),
        )
        .await;
    let (keep, show) = (text(&written["ids"], "keep"), text(&written["ids"], "show"));
    site.done("plan_write", json!({ "issues": [{ "id": show, "blocked_by": [] }] }))
        .await;
    let drawn = site
        .done(
            "plan_draw",
            json!({ "items": [
                { "id": "flow", "kind": "frame", "text": "Send" },
                { "id": "tap", "kind": "shape", "shape": "step", "text": "Tap", "frame": "flow" },
                { "id": "online", "kind": "shape", "shape": "decision", "text": "Online?", "frame": "flow" },
                { "id": "next", "kind": "arrow", "from": "tap", "to": "online" },
                { "id": "order", "kind": "arrow", "from": keep, "to": show },
            ] }),
        )
        .await;
    let read = site.done("plan_get", json!({})).await;

    assert!(drawn["ids"]["order"].is_null());
    assert_eq!(read["plan"]["title"], "Offline deliveries");
    assert_eq!(rows(&read["plan"], "epics")[0]["title"], "Offline");
    let issues = rows(&read["plan"], "issues");
    assert_eq!(titled(issues, "title", "Show the queue")["blocked_by"], json!([keep]));
    assert_eq!(
        titled(issues, "title", "Keep an action")["criteria"],
        json!(["It is sent later."])
    );
    assert_eq!(rows(&read, "facts")[0]["text"], "How long do we keep it?");
    let board = rows(&read, "board");
    assert_eq!(titled(board, "text", "Tap")["frame"], drawn["ids"]["flow"]);
    assert_eq!(titled(board, "kind", "arrow")["to"], drawn["ids"]["online"]);
    assert_eq!(board.len(), 4);
}

// One wrong entry undoes the whole call.
// GIVEN a plan without epics
// WHEN plan_write adds an epic and an issue whose blocker does not exist
// THEN it is refused
// AND the plan has no epic and no issue
#[laravel::test]
async fn plan_write_with_a_wrong_entry_saves_nothing(app: Application) {
    let site = a_site(app).await;

    let refused = site
        .call(
            "plan_write",
            json!({
                "epics": [{ "id": "e", "title": "Offline" }],
                "issues": [{ "id": "i", "epic": "e", "title": "Keep", "blocked_by": ["nothing"] }],
            }),
        )
        .await;
    let read = site.done("plan_get", json!({})).await;

    assert!(failure_text(&refused).contains("Nothing is called 'nothing'."));
    assert!(rows(&read["plan"], "epics").is_empty());
    assert!(rows(&read["plan"], "issues").is_empty());
}

fn rect(item: &Value) -> (f64, f64, f64, f64) {
    let number = |field: &str| item[field].as_f64().expect("a number");

    (number("x"), number("y"), number("w"), number("h"))
}

fn overlap(a: &Value, b: &Value) -> bool {
    let ((ax, ay, aw, ah), (bx, by, bw, bh)) = (rect(a), rect(b));

    ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah
}

// The server finds room for what is new and leaves the rest where it is.
// GIVEN a frame and a sticky that a person placed
// WHEN the agent draws an item beside the sticky, several in the frame and a new frame with a flow
// THEN the person's items have the same place and size
// AND no two items overlap, except a frame and what is in it
#[laravel::test]
async fn drawing_moves_nothing_and_overlaps_nothing(app: Application) {
    let site = a_site(app).await;
    let (frame, sticky) = (uuid(), uuid());
    let placed = |id, kind, x: f64, y: f64, w: f64, h: f64| json!({ "plan_item_id": id, "kind": kind, "body": {}, "x": x, "y": y, "w": w, "h": h, "z": 1.0 });
    site.app
        .patch(format!("{PLANS}/{}/board", site.plan_id))
        .json(json!({
            "upsert": [placed(frame, "frame", 3.0, 7.0, 480.0, 320.0), placed(sticky, "sticky", 520.0, 40.0, 160.0, 160.0)],
            "remove": [],
        }))
        .acting_as(&site.owner)
        .await
        .assert_successful();
    let before = site.board().await;
    let in_frame = (0..8).map(|number| json!({ "id": format!("in{number}"), "kind": "sticky", "frame": frame }));
    let mut items: Vec<Value> = in_frame.collect();
    items.extend([
        json!({ "id": "near", "kind": "sticky", "text": "word ".repeat(60) }),
        json!({ "id": "link", "kind": "arrow", "from": sticky, "to": "near" }),
        json!({ "id": "flow", "kind": "frame" }),
        json!({ "id": "a", "kind": "shape", "frame": "flow" }),
        json!({ "id": "b", "kind": "shape", "frame": "flow" }),
        json!({ "id": "step", "kind": "arrow", "from": "a", "to": "b" }),
        json!({ "id": "alone", "kind": "text", "text": "Note" }),
    ]);

    let drawn = site.done("plan_draw", json!({ "items": items })).await;
    let after = site.board().await;

    for item in &before {
        let id = item["plan_item_id"].as_str().expect("an id");
        assert_eq!(rect(titled(&after, "plan_item_id", id)), rect(item));
    }
    let near = titled(&after, "plan_item_id", &text(&drawn["ids"], "near"));
    assert!(rect(near).0 >= 680.0, "{near}");
    let boxes: Vec<&Value> = after.iter().filter(|item| item["kind"] != "arrow").collect();
    assert_eq!(boxes.len(), before.len() + 13);
    for (index, a) in boxes.iter().enumerate() {
        for b in &boxes[index + 1..] {
            let is_inside = a["frame_id"] == b["plan_item_id"] || b["frame_id"] == a["plan_item_id"];
            assert!(is_inside || !overlap(a, b), "{a} overlaps {b}");
        }
    }
}

// An agent composes from the catalog, and what the catalog does not have is refused before anything is saved.
// GIVEN a screen that the agent made with a button and a text
// WHEN it sets the look of the button to "outline", then to "shiny" together with a new text
// THEN the first change touches only the button, and the screen from before it stays as a version
// AND the second is refused with the allowed looks, and saves nothing
#[laravel::test]
async fn mockup_write_refuses_what_the_catalog_does_not_have(app: Application) {
    let site = a_site(app).await;
    let part = |kind: &str, order: u8| json!({ "type": kind, "place": { "parent": null, "slot": "children", "order": order }, "props": {} });
    let created = site
        .done(
            "mockup_write",
            json!({ "name": "Queue", "parts": { "retry": part("Button", 0), "note": part("Text", 1) } }),
        )
        .await;
    let mockup = text(&created, "key");
    let set = |part_id: &str, props: Value| json!({ "op": "set", "part_id": part_id, "props": props });

    let outlined = site
        .done(
            "mockup_write",
            json!({ "mockup": mockup, "edits": [set("retry", json!({ "variant": "outline" }))] }),
        )
        .await;
    let refused = site
        .call(
            "mockup_write",
            json!({ "mockup": mockup, "edits": [
                set("note", json!({ "text": "Waiting" })),
                set("retry", json!({ "variant": "shiny" })),
            ] }),
        )
        .await;
    let read = site.done("mockup_get", json!({ "mockup": mockup })).await;

    assert_eq!(
        outlined["content"]["parts"]["note"],
        created["content"]["parts"]["note"]
    );
    assert!(failure_text(&refused).contains("default, outline, secondary, ghost, destructive, link"));
    assert_eq!(read["mockup"]["content"], outlined["content"]);
    let versions: Value = site
        .app
        .get(format!("/api/workspaces/acme/mockups/{mockup}/versions"))
        .acting_as(&site.owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(versions.as_array().expect("versions").len(), 1);
    assert_eq!(versions[0]["is_current"], false);
    assert_eq!(site.board().await[0]["mockup_id"], created["mockup_id"]);
}
