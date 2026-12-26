use crate::common::roster;

use crate::common::http;

use app::models::{User, Workspace};
use http::a_project;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join};
use serde_json::{Map, Value, json};

const MOCKUPS: &str = "/api/workspaces/acme/mockups";

async fn an_owner() -> User {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;

    owner
}

async fn a_member(owner: &User) -> User {
    let member = a_user("member@example.com").await;
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .unwrap_or_else(|| panic!("no workspace of {}", owner.email));
    join(&workspace, &member, "member").await;

    member
}

fn part(kind: &str, parent: Option<&str>) -> Value {
    json!({ "type": kind, "place": { "parent": parent, "slot": "children", "order": 0 }, "props": {} })
}

async fn post(app: &Application, user: &User, url: String, body: Value) -> Value {
    let reply = app.post(url).json(body).acting_as(user).await;

    reply.assert_successful().json()
}

async fn read(app: &Application, user: &User, url: String) -> Value {
    app.get(url).acting_as(user).await.assert_ok().json()
}

/// Returns the URL of the new mockup.
async fn a_mockup(app: &Application, user: &User, name: &str, kind: &str, parts: Value) -> String {
    let body = json!({
        "name": name, "kind": kind, "device": "phone", "content": { "parts": parts, "html": null },
    });
    let mockup = post(app, user, MOCKUPS.to_owned(), body).await;

    format!("{MOCKUPS}/{}", mockup["mockup_id"].as_str().expect("an id"))
}

fn id_of(url: &str) -> &str {
    url.rsplit('/').next().expect("an id")
}

async fn refused_edits(app: &Application, user: &User, url: &str, body: Value) -> Value {
    let reply = app.post(format!("{url}/edits")).json(body).acting_as(user).await;

    reply.assert_unprocessable().json()["errors"]["edits"][0].clone()
}

// Someone outside the workspace, and a key of one project, do not find a mockup.
// GIVEN a screen without a project, a stranger and a key limited to project WEB
// WHEN each reads, changes or lists it
// THEN the reply is 404, and the key's list is empty
#[laravel::test]
async fn a_mockup_is_invisible_without_access(app: Application) {
    let owner = an_owner().await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let url = a_mockup(&app, &owner, "Home", "screen", json!({})).await;
    let stranger = a_user("stranger@example.com").await;
    let body = json!({ "name": "CI", "scope": "write", "project_ids": [web["project_id"]] });
    let key = post(&app, &owner, "/api/workspaces/acme/connections".to_owned(), body).await;
    let bearer = format!("Bearer {}", key["token"].as_str().expect("a token"));

    for path in ["", "/versions"] {
        let path = format!("{url}{path}");
        app.get(&path).acting_as(&stranger).await.assert_not_found();
        app.get(&path).header("Authorization", &bearer).await.assert_not_found();
    }
    app.get(MOCKUPS).acting_as(&stranger).await.assert_not_found();
    for path in ["edits", "approve", "duplicate", "restore"] {
        app.post(format!("{url}/{path}"))
            .json(json!({ "edits": [] }))
            .acting_as(&stranger)
            .await
            .assert_not_found();
    }
    app.delete(&url)
        .header("Authorization", &bearer)
        .await
        .assert_not_found();
    let seen: Value = app
        .get(MOCKUPS)
        .header("Authorization", &bearer)
        .await
        .assert_ok()
        .json();
    assert_eq!(seen, json!([]));
}

// A part moves between two screens in one request, or not at all.
// GIVEN a text on screen "A" and an empty screen "B"
// WHEN one request adds it to "B" and removes it from "A"
// THEN only "B" has it, with its empty text kept
// AND a request whose removal fails changes neither screen
#[laravel::test]
async fn a_part_moves_between_screens_in_one_request(app: Application) {
    let owner = an_owner().await;
    let mut text = part("Text", None);
    text["props"] = json!({ "text": "" });
    let a = a_mockup(&app, &owner, "A", "screen", json!({ "p1": text })).await;
    let b = a_mockup(&app, &owner, "B", "screen", json!({})).await;
    let add = json!({ "op": "add", "part_id": "p2", "part": text });
    let body = |removed: &str| {
        json!({
            "edits": [add],
            "from": { "mockup_id": id_of(&a), "edits": [{ "op": "remove", "part_id": removed }] },
        })
    };

    refused_edits(&app, &owner, &b, body("gone")).await;
    assert_eq!(read(&app, &owner, b.clone()).await["content"]["parts"], json!({}));

    let moved = post(&app, &owner, format!("{b}/edits"), body("p1")).await;

    assert_eq!(moved["content"]["parts"]["p2"]["props"]["text"], "");
    assert_eq!(moved["from"]["content"]["parts"], json!({}));
}

// No request puts a part inside itself or a component inside itself.
// GIVEN a stack that holds a stack, and components "Card" and "Row" where "Row" uses "Card"
// WHEN I move the outer stack into the inner one, or add "Row" to "Card"
// THEN both are refused with a sentence
#[laravel::test]
async fn nothing_contains_itself(app: Application) {
    let owner = an_owner().await;
    let stacks = json!({ "outer": part("Stack", None), "inner": part("Stack", Some("outer")) });
    let screen = a_mockup(&app, &owner, "Home", "screen", stacks).await;
    let card = a_mockup(&app, &owner, "Card", "component", json!({})).await;
    let uses_card = json!({ "p1": part(&format!("own:{}", id_of(&card)), None) });
    let row = a_mockup(&app, &owner, "Row", "component", uses_card).await;

    let place = json!({ "parent": "inner", "slot": "children", "order": 0 });
    let moved = json!({ "edits": [{ "op": "move", "part_id": "outer", "place": place }] });
    let added = json!({
        "edits": [{ "op": "add", "part_id": "p2", "part": part(&format!("own:{}", id_of(&row)), None) }],
    });

    assert_eq!(
        refused_edits(&app, &owner, &screen, moved).await,
        "A part cannot be inside itself."
    );
    assert_eq!(
        refused_edits(&app, &owner, &card, added).await,
        "A component cannot contain itself."
    );
}

// An approved version stays as it was, also when a component it uses changes.
// GIVEN an approved screen that uses the component "Card"
// WHEN "Card" gets a part, and I then restore version 1
// THEN version 1 still has the empty "Card" and the screen says it changed since approval
// AND the restore names the version saved before it
#[laravel::test]
async fn an_approved_version_never_changes(app: Application) {
    let owner = an_owner().await;
    let card = a_mockup(&app, &owner, "Card", "component", json!({})).await;
    let uses_card = json!({ "p1": part(&format!("own:{}", id_of(&card)), None) });
    let screen = a_mockup(&app, &owner, "Home", "screen", uses_card).await;
    let approved = post(&app, &owner, format!("{screen}/approve"), json!({})).await;
    assert_eq!(approved["approved_version"], 1);
    assert_eq!(approved["is_changed_since_approval"], false);

    let edits = json!({ "edits": [{ "op": "add", "part_id": "t", "part": part("Text", None) }] });
    post(&app, &owner, format!("{card}/edits"), edits).await;

    let version = read(&app, &owner, format!("{screen}/versions/1")).await;
    assert_eq!(version["components"][0]["content"]["parts"], json!({}));
    assert_eq!(
        read(&app, &owner, screen.clone()).await["is_changed_since_approval"],
        true
    );

    let restored = post(&app, &owner, format!("{screen}/versions/1/restore"), json!({})).await;
    let versions = read(&app, &owner, format!("{screen}/versions")).await;

    assert_eq!(restored["saved_version"], 2);
    assert_eq!(versions[0]["is_current"], true);
    assert_eq!(versions.as_array().map(Vec::len), Some(2));
}

// A deleted screen comes back whole, and only its author edits a comment.
// GIVEN a screen with a saved version and a comment of the owner
// WHEN a member edits the comment, then I delete the screen and restore it
// THEN the member gets 403
// AND the version and the comment are back
#[laravel::test]
async fn a_restored_screen_keeps_versions_and_comments(app: Application) {
    let owner = an_owner().await;
    let screen = a_mockup(&app, &owner, "Home", "screen", json!({})).await;
    let comment_id = laravel::str::uuid();
    post(&app, &owner, format!("{screen}/versions"), json!({})).await;
    let comment = json!({ "comment_id": comment_id, "part_id": null, "x": 0.5, "y": 0, "body": "Too wide" });
    post(&app, &owner, format!("{screen}/comments"), comment).await;
    let member = a_member(&owner).await;

    app.patch(format!("{screen}/comments/{comment_id}"))
        .json(json!({ "body": "Fine" }))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.delete(&screen).acting_as(&owner).await.assert_no_content();
    app.get(&screen).acting_as(&owner).await.assert_not_found();
    let restored = post(&app, &owner, format!("{screen}/restore"), json!({})).await;

    assert_eq!(restored["comments"][0]["body"], "Too wide");
    let versions = read(&app, &owner, format!("{screen}/versions")).await;
    assert_eq!(versions[0]["number"], 1);
}

// A large screen is accepted and one over the limit is refused.
// GIVEN screens of 300 parts
// WHEN one of them has texts that make it larger than 1 MB
// THEN it is refused with a sentence
#[laravel::test]
async fn a_screen_has_a_size_limit(app: Application) {
    let owner = an_owner().await;
    let parts = |text: &str| -> Value {
        let mut part = part("Text", None);
        part["props"] = json!({ "text": text });
        Value::Object((0..300).map(|i| (format!("p{i}"), part.clone())).collect::<Map<_, _>>())
    };
    a_mockup(&app, &owner, "Large", "screen", parts("Hello")).await;

    let body = json!({
        "name": "Huge", "device": "phone", "content": { "parts": parts(&"a".repeat(4000)), "html": null },
    });
    let reply = app.post(MOCKUPS).json(body).acting_as(&owner).await;

    let refused: Value = reply.assert_unprocessable().json();
    assert_eq!(
        refused["errors"]["edits"][0],
        "This screen is too large. Remove some parts or shorten its texts."
    );
}

// A variant takes the place of the first screen, and a screen can be copied into a plan.
// GIVEN screen "Home" and its variant "Home B" with a text
// WHEN I use the variant and duplicate "Home" into a plan
// THEN "Home" keeps its key and has the text, and the variant is gone
// AND the plan lists the copy
#[laravel::test]
async fn a_variant_is_used_and_copied_into_a_plan(app: Application) {
    let owner = an_owner().await;
    let screen = a_mockup(&app, &owner, "Home", "screen", json!({})).await;
    let variant = post(&app, &owner, format!("{screen}/variants"), json!({})).await;
    assert_eq!(variant["name"], "Home B");
    let variant_url = format!("{MOCKUPS}/{}", variant["mockup_id"].as_str().expect("an id"));
    let edits = json!({ "edits": [{ "op": "add", "part_id": "t", "part": part("Text", None) }] });
    post(&app, &owner, format!("{variant_url}/edits"), edits).await;

    let used = post(&app, &owner, format!("{variant_url}/use"), json!({})).await;

    assert_eq!(used["key"], "MCK-1");
    assert_eq!(used["content"]["parts"]["t"]["type"], "Text");
    app.get(&variant_url).acting_as(&owner).await.assert_not_found();

    let plan = post(&app, &owner, "/api/workspaces/acme/plans".to_owned(), json!({})).await;
    let plan_id = plan["plan_id"].as_str().expect("an id");
    post(
        &app,
        &owner,
        format!("{screen}/duplicate"),
        json!({ "plan_id": plan_id }),
    )
    .await;

    let listed = read(&app, &owner, format!("/api/workspaces/acme/plans/{plan_id}/mockups")).await;
    assert_eq!(listed[0]["name"], "Home copy");
    assert_eq!(listed[0]["plan"]["plan_id"], plan_id);
}
