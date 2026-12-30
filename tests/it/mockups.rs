use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::actions::mockups::links::link_issue_mockups;
use app::models::{PlanItem, User, Workspace};
use http::{a_project, an_api_key, an_issue};
use laravel::db::{self, Json};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use mcp::tool;
use roster::{a_user, a_workspace, join};
use serde_json::{Map, Value, json};

const MOCKUPS: &str = "/api/workspaces/acme/mockups";
const PLANS: &str = "/api/workspaces/acme/plans";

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

fn uuid_of(value: &Value) -> Uuid {
    value.as_str().expect("an id").parse().expect("a uuid")
}

/// Returns the token of a key that may write in one project.
async fn a_project_key(app: &Application, user: &User, project: &Value) -> String {
    let body = json!({ "name": "CI", "scope": "write", "project_ids": [project["project_id"]] });
    let key = post(app, user, "/api/workspaces/acme/connections".to_owned(), body).await;

    key["token"].as_str().expect("a token").to_owned()
}

async fn a_screen_in(app: &Application, user: &User, url: &str, name: &str, project: &Value, parts: Value) -> Value {
    let body = json!({
        "name": name, "device": "phone", "project_id": project["project_id"],
        "content": { "parts": parts, "html": null },
    });

    post(app, user, url.to_owned(), body).await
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
    let bearer = format!("Bearer {}", a_project_key(&app, &owner, &web).await);
    let previews = format!("/api/workspaces/acme/mockup-previews?ids={}", id_of(&url));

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
    app.get(&previews).acting_as(&stranger).await.assert_not_found();
    let shown: Value = app
        .get(&previews)
        .header("Authorization", &bearer)
        .await
        .assert_ok()
        .json();
    assert_eq!(shown["screens"], json!([]));
}

// A part moves between two screens in one request, or not at all.
// GIVEN a stack with an empty text on screen "A" and an empty screen "B"
// WHEN one request names the stack on "A" and a place on "B"
// THEN "B" has the stack and its text as they are on the server, and "A" has neither
// AND a request for a part that "A" does not have changes neither screen
#[laravel::test]
async fn a_part_moves_between_screens_in_one_request(app: Application) {
    let owner = an_owner().await;
    let mut inside = part("Text", Some("s"));
    inside["props"] = json!({ "text": "" });
    let a = a_mockup(
        &app,
        &owner,
        "A",
        "screen",
        json!({ "s": part("Stack", None), "t": inside }),
    )
    .await;
    let b = a_mockup(&app, &owner, "B", "screen", json!({})).await;
    let body = |part_id: &str| {
        let place = json!({ "parent": null, "slot": "children", "order": 0 });

        json!({ "edits": [], "from": { "mockup_id": id_of(&a), "part_id": part_id, "place": place } })
    };

    refused_edits(&app, &owner, &b, body("gone")).await;
    assert_eq!(read(&app, &owner, b.clone()).await["content"]["parts"], json!({}));

    let moved = post(&app, &owner, format!("{b}/edits"), body("s")).await;

    assert_eq!(moved["part_id"], "s");
    assert_eq!(moved["content"]["parts"]["t"]["props"]["text"], "");
    assert_eq!(moved["content"]["parts"]["t"]["place"]["parent"], "s");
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
// THEN version 1 still has the empty "Card", and the screen says it changed since approval
// AND the restore gives the screen its own empty copy of "Card", approved, and leaves "Card" as it is
#[laravel::test]
async fn an_approved_version_never_changes(app: Application) {
    let owner = an_owner().await;
    let card = a_mockup(&app, &owner, "Card", "component", json!({})).await;
    let card_type = format!("own:{}", id_of(&card));
    let screen = a_mockup(&app, &owner, "Home", "screen", json!({ "p1": part(&card_type, None) })).await;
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

    assert_eq!(restored["saved_version"], 2);
    assert_eq!(restored["approved_version"], 3);
    assert_eq!(restored["is_changed_since_approval"], false);
    assert_ne!(restored["content"]["parts"]["p1"]["type"], card_type);
    let page = read(&app, &owner, screen.clone()).await;
    let copy = page["components"]
        .as_array()
        .expect("components")
        .iter()
        .find(|component| component["name"] == "Card 2")
        .expect("a copy");
    assert_eq!(copy["content"]["parts"], json!({}));
    let kept = read(&app, &owner, card.clone()).await;
    assert_eq!(kept["content"]["parts"]["t"]["type"], "Text");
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
    let named = names(&app, &owner, draft_id, &linked_url, &criteria_url).await;

    assert_eq!(used["is_changed_since_approval"], false);
    assert!(used["approved_version"].is_number());
    let criterion = "Matches mockup MCK-1";
    let screens = json!([variant_id, screen["mockup_id"]]);
    let expected = json!({ "draft": [criterion], "screens": screens, "linked": ["MCK-1"], "issue": criterion });
    assert_eq!(named, expected);

    let undone = post(&app, &owner, format!("{variant_url}/use/undo"), json!({})).await;
    let named = names(&app, &owner, draft_id, &linked_url, &criteria_url).await;

    assert_eq!(undone["approved_version"], Value::Null);
    let criterion = "Matches mockup MCK-2";
    let expected = json!({ "draft": [criterion], "screens": [variant_id], "linked": ["MCK-2"], "issue": criterion });
    assert_eq!(named, expected);
}

// A component stays in its project, and a copy into another project takes it along.
// GIVEN screen "Home" of project WEB with WEB's component "Card", and a screen of WEB that names a component of API
// WHEN I copy "Home" into a plan of API, and a key of WEB reads the saved version of the other screen
// THEN the copy uses API's own "Card" with the same parts
// AND the version holds nothing of API's component
#[laravel::test]
async fn a_component_stays_inside_its_project(app: Application) {
    let owner = an_owner().await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let api = a_project(&app, "acme", &owner, "API").await;
    let body = json!({
        "name": "Card", "kind": "component", "device": "phone", "project_id": web["project_id"],
        "content": { "parts": { "t": part("Text", None) }, "html": null },
    });
    let card = post(&app, &owner, MOCKUPS.to_owned(), body).await;
    let card_type = format!("own:{}", card["mockup_id"].as_str().expect("an id"));
    let uses_card = json!({ "p1": part(&card_type, None) });
    let home = a_screen_in(&app, &owner, MOCKUPS, "Home", &web, uses_card).await;

    let plan = post(
        &app,
        &owner,
        PLANS.to_owned(),
        json!({ "project_id": api["project_id"] }),
    )
    .await;
    let plan_id = plan["plan_id"].as_str().expect("an id");
    let url = format!("{MOCKUPS}/{}/duplicate", home["mockup_id"].as_str().expect("an id"));
    let copy = post(&app, &owner, url, json!({ "plan_id": plan_id })).await;

    assert_eq!(copy["project"]["key"], "API");
    let copied_type = copy["content"]["parts"]["p1"]["type"].clone();
    assert_ne!(copied_type, card_type);
    let listed = read(&app, &owner, format!("{PLANS}/{plan_id}/mockups")).await;
    let component = listed
        .as_array()
        .expect("mockups")
        .iter()
        .find(|row| row["kind"] == "component")
        .expect("a component");
    assert_eq!(
        copied_type,
        format!("own:{}", component["mockup_id"].as_str().expect("an id"))
    );
    assert_eq!(component["name"], "Card");
    assert_eq!(component["content"]["parts"]["t"]["type"], "Text");

    let foreign = json!({ "p1": part(copied_type.as_str().expect("a type"), None) });
    let other = a_screen_in(&app, &owner, MOCKUPS, "Other", &web, foreign).await;
    let other_url = format!("{MOCKUPS}/{}", other["mockup_id"].as_str().expect("an id"));
    post(&app, &owner, format!("{other_url}/versions"), json!({})).await;
    let bearer = format!("Bearer {}", a_project_key(&app, &owner, &web).await);
    let version: Value = app
        .get(format!("{other_url}/versions/1"))
        .header("Authorization", &bearer)
        .await
        .assert_ok()
        .json();

    assert_eq!(version["components"], json!([]));
}

// Approving writes the criterion into the chosen draft issues, all of them or none.
// GIVEN a screen of a plan, a draft "A" that has 50 criteria and a draft "B" that has none
// WHEN I approve the screen into "B" and "A", and then into "B" alone
// THEN the first is refused with the name of "A", and nothing changes
// AND the second adds "Matches mockup MCK-1" to "B"
#[laravel::test]
async fn an_approval_reaches_every_chosen_draft_or_none(app: Application) {
    let owner = an_owner().await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let plan = post(
        &app,
        &owner,
        PLANS.to_owned(),
        json!({ "project_id": web["project_id"] }),
    )
    .await;
    let plan_url = format!("{PLANS}/{}", plan["plan_id"].as_str().expect("an id"));
    let (epic, a, b) = (laravel::str::uuid(), laravel::str::uuid(), laravel::str::uuid());
    let items = [
        (epic, "epic", "Retry", None),
        (a, "issue", "A", Some(epic)),
        (b, "issue", "B", Some(epic)),
    ];
    for (plan_item_id, kind, title, epic_item_id) in items {
        let body = json!({
            "kind": kind, "plan_item_id": plan_item_id, "title": title, "epic_item_id": epic_item_id,
        });
        post(&app, &owner, format!("{plan_url}/items"), body).await;
    }
    let mut full = PlanItem::find(a).await.expect("a query").expect("a draft");
    let mut body = full.body.0.clone();
    body.criteria = (0..50).map(|number| format!("Check {number}")).collect();
    update!(full { body: Json(body) }).await.expect("a saved draft");
    let screen = a_screen_in(&app, &owner, &format!("{plan_url}/mockups"), "Home", &web, json!({})).await;
    let screen_url = format!("{MOCKUPS}/{}", screen["mockup_id"].as_str().expect("an id"));

    let reply = app
        .post(format!("{screen_url}/approve"))
        .json(json!({ "draft_ids": [b, a] }))
        .acting_as(&owner)
        .await;

    let refused: Value = reply.assert_unprocessable().json();
    assert_eq!(
        refused["errors"]["draft_ids"][0],
        "“A” already has 50 criteria. Remove one, then approve again."
    );
    let draft = PlanItem::find(b).await.expect("a query").expect("a draft");
    assert!(draft.body.0.criteria.is_empty());
    assert_eq!(
        read(&app, &owner, screen_url.clone()).await["approved_version"],
        Value::Null
    );

    post(
        &app,
        &owner,
        format!("{screen_url}/approve"),
        json!({ "draft_ids": [b] }),
    )
    .await;

    let draft = PlanItem::find(b).await.expect("a query").expect("a draft");
    assert_eq!(draft.body.0.criteria, ["Matches mockup MCK-1"]);
    assert_eq!(draft.body.0.mockup_ids, [uuid_of(&screen["mockup_id"])]);
}

// An issue lists its screens, and an agent gets the approved design as code.
// GIVEN an issue linked to an approved screen with the button "Retry"
// WHEN the button is then renamed to "Later"
// THEN the issue lists the screen as approved, and the screen lists the issue
// AND `mockup_get` still gives the code with "Retry"
// AND a key of another project does not read the issue's screens
#[laravel::test]
async fn an_issue_keeps_its_approved_design(app: Application) {
    let owner = an_owner().await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let api = a_project(&app, "acme", &owner, "API").await;
    let mut button = part("Button", None);
    button["props"] = json!({ "text": "Retry", "variant": "outline" });
    let screen = a_screen_in(&app, &owner, MOCKUPS, "Home", &web, json!({ "b": button })).await;
    let screen_id = uuid_of(&screen["mockup_id"]);
    let screen_url = format!("{MOCKUPS}/{screen_id}");
    post(&app, &owner, format!("{screen_url}/approve"), json!({})).await;
    let issue = an_issue(&app, "acme", &web, &owner, "Retry button").await;
    let issue_id = uuid_of(&issue["issue_id"]);
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("a workspace");
    db::transaction(async |tx| link_issue_mockups(tx, workspace.id, issue_id, &[screen_id]).await)
        .await
        .expect("a link");

    let edits = json!({ "edits": [{ "op": "set", "part_id": "b", "props": { "text": "Later" } }] });
    post(&app, &owner, format!("{screen_url}/edits"), edits).await;

    let linked_url = "/api/workspaces/acme/issues/WEB-1/mockups".to_owned();
    let linked = read(&app, &owner, linked_url.clone()).await;
    assert_eq!(linked[0]["key"], "MCK-1");
    assert_eq!(linked[0]["is_approved"], true);
    assert_eq!(read(&app, &owner, screen_url).await["issues"][0]["key"], "WEB-1");
    let token = an_api_key(&app, &owner, "write").await;
    let got = tool(&app, &token, "mockup_get", json!({ "mockup": "MCK-1" })).await;
    assert_eq!(
        got["structuredContent"]["build"]["code"],
        r#"<Button variant="outline">Retry</Button>"#
    );
    let other = format!("Bearer {}", a_project_key(&app, &owner, &api).await);
    app.get(&linked_url)
        .header("Authorization", &other)
        .await
        .assert_not_found();
}

// A screen nested deeper than the server can walk is refused.
// GIVEN 65 stacks, each inside the one before
// WHEN I create a screen of them
// THEN it is refused with a sentence
#[laravel::test]
async fn a_screen_has_a_depth_limit(app: Application) {
    let owner = an_owner().await;
    let stacks: Map<String, Value> = (0..65)
        .map(|level| {
            let parent = (level > 0).then(|| format!("s{}", level - 1));

            (format!("s{level}"), part("Stack", parent.as_deref()))
        })
        .collect();

    let body = json!({ "name": "Deep", "device": "phone", "content": { "parts": stacks, "html": null } });
    let reply = app.post(MOCKUPS).json(body).acting_as(&owner).await;

    let refused: Value = reply.assert_unprocessable().json();
    assert_eq!(refused["errors"]["edits"][0], "Parts can be at most 64 levels deep.");
}

// Undo takes out what it added, and leaves what was put into it since.
// GIVEN a stack moved from "A" into a new stack "w" on "B", and a text "q" that was then added to "w"
// WHEN the move is undone, which removes "w" only if it is empty
// THEN the stack is back on "A", and the reply says that something was kept
// AND "B" still has "w" and "q"
// AND with "q" gone, the same removal takes "w" out
#[laravel::test]
async fn undo_keeps_what_others_added(app: Application) {
    let owner = an_owner().await;
    let a = a_mockup(&app, &owner, "A", "screen", json!({ "s": part("Stack", None) })).await;
    let b = a_mockup(&app, &owner, "B", "screen", json!({})).await;
    let remove_wrap = json!({ "op": "remove", "part_id": "w", "if_empty": true });
    let root = json!({ "parent": null, "slot": "children", "order": 0 });
    let in_wrap = json!({ "parent": "w", "slot": "children", "order": 0 });
    let moved = json!({
        "edits": [{ "op": "add", "part_id": "w", "part": part("Stack", None) }],
        "from": { "mockup_id": id_of(&a), "part_id": "s", "place": in_wrap },
    });
    post(&app, &owner, format!("{b}/edits"), moved).await;
    let added = json!({ "edits": [{ "op": "add", "part_id": "q", "part": part("Text", Some("w")) }] });
    post(&app, &owner, format!("{b}/edits"), added).await;

    let undo = json!({
        "edits": [],
        "from": { "mockup_id": id_of(&b), "part_id": "s", "place": root, "edits": [remove_wrap] },
    });
    let undone = post(&app, &owner, format!("{a}/edits"), undo).await;

    assert_eq!(undone["is_kept"], true);
    assert_eq!(undone["content"]["parts"]["s"]["type"], "Stack");
    assert_eq!(undone["from"]["content"]["parts"]["w"]["type"], "Stack");
    assert_eq!(undone["from"]["content"]["parts"]["q"]["type"], "Text");

    let emptied = json!({ "edits": [{ "op": "remove", "part_id": "q" }, remove_wrap] });
    let emptied = post(&app, &owner, format!("{b}/edits"), emptied).await;

    assert_eq!(emptied["is_kept"], false);
    assert_eq!(emptied["content"]["parts"], json!({}));
}

/// The criteria and screens of a draft, the screens that an issue lists, and its first criterion.
async fn names(app: &Application, user: &User, draft_id: Uuid, linked_url: &str, criteria_url: &str) -> Value {
    let draft = PlanItem::find(draft_id).await.expect("a query").expect("a draft");
    let linked = read(app, user, linked_url.to_owned()).await;
    let keys: Vec<&Value> = linked
        .as_array()
        .expect("a list")
        .iter()
        .map(|row| &row["key"])
        .collect();
    let criteria = read(app, user, criteria_url.to_owned()).await;

    json!({
        "draft": draft.body.0.criteria,
        "screens": draft.body.0.mockup_ids,
        "linked": keys,
        "issue": criteria["criteria"][0]["text"],
    })
}

// A chosen variant keeps its approval and what names it, and Undo gives them back.
// GIVEN an approved variant MCK-2 that a draft and a created issue name in a criterion
// WHEN I use the variant
// THEN MCK-1 is approved, and the draft and the issue name MCK-1
// AND after Undo MCK-1 is not approved, and both name MCK-2 again
#[laravel::test]
async fn a_chosen_variant_keeps_its_approval_and_links(app: Application) {
    let owner = an_owner().await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let in_web = json!({ "project_id": web["project_id"] });
    let plan = post(&app, &owner, PLANS.to_owned(), in_web).await;
    let plan_url = format!("{PLANS}/{}", plan["plan_id"].as_str().expect("an id"));
    let (epic, draft_id) = (laravel::str::uuid(), laravel::str::uuid());
    let items = [
        json!({ "kind": "epic", "plan_item_id": epic, "title": "Retry", "epic_item_id": null }),
        json!({ "kind": "issue", "plan_item_id": draft_id, "title": "A", "epic_item_id": epic }),
    ];
    for body in items {
        post(&app, &owner, format!("{plan_url}/items"), body).await;
    }
    let screen = a_screen_in(&app, &owner, &format!("{plan_url}/mockups"), "Home", &web, json!({})).await;
    let screen_url = format!("{MOCKUPS}/{}", screen["mockup_id"].as_str().expect("an id"));
    let variant = post(&app, &owner, format!("{screen_url}/variants"), json!({})).await;
    let variant_id = uuid_of(&variant["mockup_id"]);
    let variant_url = format!("{MOCKUPS}/{variant_id}");
    let edits = json!({ "edits": [{ "op": "add", "part_id": "t", "part": part("Text", None) }] });
    post(&app, &owner, format!("{variant_url}/edits"), edits).await;
    let approval = json!({ "draft_ids": [draft_id] });
    post(&app, &owner, format!("{variant_url}/approve"), approval).await;
    let issue = an_issue(&app, "acme", &web, &owner, "Retry button").await;
    let issue_id = uuid_of(&issue["issue_id"]);
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("a workspace");
    db::transaction(async |tx| link_issue_mockups(tx, workspace.id, issue_id, &[variant_id]).await)
        .await
        .expect("a link");
    let criteria_url = format!(
        "/api/workspaces/acme/projects/{}/issues/{issue_id}/criteria",
        web["project_id"].as_str().expect("an id")
    );
    let criterion = json!({ "text": "Matches mockup MCK-2" });
    post(&app, &owner, criteria_url.clone(), criterion).await;
    let linked_url = "/api/workspaces/acme/issues/WEB-1/mockups".to_owned();

    let used = post(&app, &owner, format!("{variant_url}/use"), json!({})).await;

    assert_eq!(used["is_changed_since_approval"], false);
    assert!(used["approved_version"].is_number());
    let draft = PlanItem::find(draft_id).await.expect("a query").expect("a draft");
    assert_eq!(draft.body.0.criteria, ["Matches mockup MCK-1"]);
    assert!(draft.body.0.mockup_ids.contains(&uuid_of(&screen["mockup_id"])));
    let linked = read(&app, &owner, linked_url.clone()).await;
    assert_eq!(linked.as_array().expect("a list").len(), 1);
    assert_eq!(linked[0]["key"], "MCK-1");
    let criteria = read(&app, &owner, criteria_url.clone()).await;
    assert_eq!(criteria["criteria"][0]["text"], "Matches mockup MCK-1");

    let undone = post(&app, &owner, format!("{variant_url}/use/undo"), json!({})).await;

    assert_eq!(undone["approved_version"], Value::Null);
    let draft = PlanItem::find(draft_id).await.expect("a query").expect("a draft");
    assert_eq!(draft.body.0.criteria, ["Matches mockup MCK-2"]);
    assert_eq!(draft.body.0.mockup_ids, [variant_id]);
    let linked = read(&app, &owner, linked_url).await;
    assert_eq!(linked.as_array().expect("a list").len(), 1);
    assert_eq!(linked[0]["key"], "MCK-2");
    let criteria = read(&app, &owner, criteria_url).await;
    assert_eq!(criteria["criteria"][0]["text"], "Matches mockup MCK-2");
}
