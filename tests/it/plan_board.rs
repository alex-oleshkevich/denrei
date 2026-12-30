use crate::common::roster;

use crate::common::http;

use app::actions::files::{purge_file, sweep_files};
use app::models::{File, User};
use http::{a_project, an_issue, an_uploaded_file, fake_default_disk, file_with_id};
use laravel::db;
use laravel::str::{Uuid, uuid};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use laravel::time::ToSpan;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const PLANS: &str = "/api/workspaces/acme/plans";

struct Plan {
    owner: User,
    project: Value,
    plan_id: Uuid,
    url: String,
}

fn id_of(value: &Value, field: &str) -> Uuid {
    value[field].as_str().expect("an id").parse().expect("a uuid")
}

async fn a_plan(app: &Application) -> Plan {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(app, "acme", &owner, "PAY").await;
    another_plan(app, owner, project).await
}

async fn another_plan(app: &Application, owner: User, project: Value) -> Plan {
    let plan: Value = app
        .post(PLANS)
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let plan_id = id_of(&plan, "plan_id");

    Plan {
        owner,
        project,
        plan_id,
        url: format!("{PLANS}/{plan_id}"),
    }
}

async fn read(app: &Application, plan: &Plan, tab: &str) -> Value {
    app.get(format!("{}/{tab}", plan.url))
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json()
}

async fn change_board(app: &Application, plan: &Plan, upsert: Vec<Value>, remove: Vec<Value>) -> TestResponse {
    app.patch(format!("{}/board", plan.url))
        .json(json!({ "upsert": upsert, "remove": remove }))
        .acting_as(&plan.owner)
        .await
}

async fn a_draft(app: &Application, plan: &Plan) -> Uuid {
    let (epic, draft) = (uuid(), uuid());
    for body in [
        json!({ "kind": "epic", "plan_item_id": epic, "title": "Offline" }),
        json!({ "kind": "issue", "plan_item_id": draft, "title": "Scan", "epic_item_id": epic }),
    ] {
        app.post(format!("{}/items", plan.url))
            .json(body)
            .acting_as(&plan.owner)
            .await
            .assert_ok();
    }

    draft
}

async fn a_screen(plan: &Plan) -> Uuid {
    let (mockup_id, plan_id, user_id) = (uuid(), plan.plan_id, plan.owner.id);
    db::transaction(async |tx| {
        db::query!(
            tx,
            "INSERT INTO mockups (id, workspace_id, plan_id, kind, name, parts, created_by, created_at, updated_at) SELECT {mockup_id}, workspace_id, id, 'screen', 'Home', '{{}}', {user_id}, now(), now() FROM plans WHERE id = {plan_id}"
        )
        .statement()
        .await?;
        Ok::<_, laravel::Error>(())
    })
    .await
    .expect("a mockup");

    mockup_id
}

fn item(id: Uuid, kind: &str, fields: Value) -> Value {
    let mut item = json!({
        "plan_item_id": id, "kind": kind, "body": {}, "x": 8.0, "y": 16.0, "w": 240.0, "h": 96.0, "z": 1.0,
        "frame_id": null, "from_id": null, "to_id": null, "file_id": null, "mockup_id": null,
        "page_id": null, "sort_order": null,
    });
    item.as_object_mut()
        .expect("an object")
        .extend(fields.as_object().expect("fields").clone());

    item
}

fn found(board: &Value, id: Uuid) -> Option<&Value> {
    board
        .as_array()
        .expect("items")
        .iter()
        .find(|item| item["plan_item_id"] == json!(id))
}

// GIVEN a plan with a draft issue, a screen, an issue of the project and an uploaded image
// WHEN one change saves a page, a frame and every kind of item
// THEN a reload has each with its place, order, frame, page and look
// AND the card is called as its issue is today
#[laravel::test]
async fn every_kind_of_board_item_is_there_after_a_reload(app: Application) {
    let _disk = fake_default_disk();
    let plan = a_plan(&app).await;
    let (draft, mockup) = (a_draft(&app, &plan).await, a_screen(&plan).await);
    let issue = an_issue(&app, "acme", &plan.project, &plan.owner, "Lost codes").await;
    let file = an_uploaded_file(&app, &plan.owner, "map.png", "image/png", 10).await;
    let [page, frame, sticky, shape, text, arrow, ink, image, card, screen] = std::array::from_fn(|_| uuid());
    let on = |id: Uuid, kind: &str, mut fields: Value| {
        fields["page_id"] = json!(page);
        item(id, kind, fields)
    };
    let points = json!([{ "x": 0.0, "y": 0.0 }, { "x": 4.0, "y": 8.0 }]);
    let target = json!({ "kind": "issue", "target_id": issue["issue_id"], "title": "Stale", "key": "X-1" });
    let items = vec![
        // The order in the request does not matter.
        on(
            arrow,
            "arrow",
            json!({ "from_id": sticky, "to_id": draft, "body": { "line": "elbow", "heads": "end" } }),
        ),
        on(
            sticky,
            "sticky",
            json!({ "frame_id": frame, "body": { "text": "Note", "hue": "amber", "size": "large" } }),
        ),
        on(
            shape,
            "shape",
            json!({ "body": { "shape": "decision", "is_locked": true, "align": "left", "is_bold": true } }),
        ),
        on(text, "text", json!({ "body": { "text": "Heading" } })),
        on(
            ink,
            "ink",
            json!({ "body": { "points": points, "drawn": { "w": 4.0, "h": 8.0 }, "pen_width": 4.0 } }),
        ),
        on(
            image,
            "image",
            json!({ "file_id": file["file_id"], "body": { "text": "map.png" } }),
        ),
        on(card, "card", json!({ "body": { "target": target } })),
        on(screen, "screen", json!({ "mockup_id": mockup, "h": 800.0 })),
        item(draft, "issue", json!({ "page_id": page, "x": 40.0 })),
        item(frame, "frame", json!({ "page_id": page, "body": { "text": "Frame" } })),
        item(page, "page", json!({ "sort_order": 0.0, "body": { "text": "Page 1" } })),
    ];

    change_board(&app, &plan, items.clone(), vec![]).await.assert_ok();

    let board = read(&app, &plan, "board").await;
    assert_eq!(board.as_array().expect("items").len(), items.len());
    for sent in &items {
        let id = id_of(sent, "plan_item_id");
        let saved = found(&board, id).expect("a saved item");
        for field in [
            "kind",
            "x",
            "y",
            "z",
            "frame_id",
            "from_id",
            "to_id",
            "file_id",
            "mockup_id",
            "page_id",
        ] {
            assert_eq!(saved[field], sent[field], "{field} of {}", sent["kind"]);
        }
        if id != card && id != draft {
            assert_eq!(saved["body"], sent["body"]);
        }
    }
    let shown = &found(&board, card).expect("a card")["body"]["target"];
    assert_eq!(
        (&shown["title"], &shown["key"]),
        (&json!("Lost codes"), &json!("PAY-1"))
    );
}

// GIVEN a board with one sticky, and a second plan with its own
// WHEN a change moves the sticky and also names what may not be there
// THEN it is refused as a whole and the sticky stays
#[laravel::test]
async fn a_refused_change_of_the_board_changes_nothing(app: Application) {
    let plan = a_plan(&app).await;
    let other = another_plan(&app, plan.owner.clone(), plan.project.clone()).await;
    let (mine, theirs, draft) = (uuid(), uuid(), a_draft(&app, &plan).await);
    change_board(&app, &plan, vec![item(mine, "sticky", json!({}))], vec![])
        .await
        .assert_ok();
    change_board(&app, &other, vec![item(theirs, "sticky", json!({}))], vec![])
        .await
        .assert_ok();
    let before = read(&app, &plan, "board").await;
    let moved = item(mine, "sticky", json!({ "x": 500.0 }));

    for (upsert, remove) in [
        (item(theirs, "sticky", json!({})), vec![]),
        (item(uuid(), "sticky", json!({})), vec![json!(theirs)]),
        (item(uuid(), "code", json!({})), vec![]),
        (
            item(uuid(), "sticky", json!({ "body": { "text": "a".repeat(10_001) } })),
            vec![],
        ),
        (item(uuid(), "sticky", json!({ "frame_id": theirs })), vec![]),
        (
            item(uuid(), "arrow", json!({ "from_id": draft, "to_id": draft })),
            vec![],
        ),
        (item(uuid(), "screen", json!({ "mockup_id": uuid() })), vec![]),
    ] {
        let refused = change_board(&app, &plan, vec![moved.clone(), upsert], remove).await;
        assert!(refused.status().is_client_error(), "{}", refused.status());
    }

    assert_eq!(read(&app, &plan, "board").await, before);
}

// GIVEN a second page with a draft's card, a sticky and a screen
// WHEN the page is removed
// THEN the draft's card is on the first page, the sticky is gone and the mockup is in the trash
// AND sending the items again brings them back once the mockup is restored
#[laravel::test]
async fn a_removed_page_takes_its_items_and_undo_brings_them_back(app: Application) {
    let plan = a_plan(&app).await;
    let (draft, mockup) = (a_draft(&app, &plan).await, a_screen(&plan).await);
    let [first, second, sticky, screen, arrow] = std::array::from_fn(|_| uuid());
    let pages = vec![
        item(first, "page", json!({ "sort_order": 0.0 })),
        item(second, "page", json!({ "sort_order": 1.0 })),
    ];
    let on_second = vec![
        item(sticky, "sticky", json!({ "page_id": second })),
        item(screen, "screen", json!({ "page_id": second, "mockup_id": mockup })),
        item(
            arrow,
            "arrow",
            json!({ "page_id": second, "from_id": sticky, "to_id": screen }),
        ),
    ];
    let card = item(draft, "issue", json!({ "page_id": second }));
    let upsert = [pages.clone(), on_second.clone(), vec![card.clone()]].concat();
    change_board(&app, &plan, upsert, vec![]).await.assert_ok();

    change_board(&app, &plan, vec![], vec![json!(second)]).await.assert_ok();

    let board = read(&app, &plan, "board").await;
    assert_eq!(board.as_array().expect("items").len(), 2);
    assert_eq!(found(&board, draft).expect("a card")["page_id"], json!(null));
    let mockups = |filter: &str| db::table("mockups").filter(db::col("id").eq(mockup) & db::col(filter).is_not_null());
    assert_eq!(mockups("deleted_at").count().await.expect("a count"), 1);
    let kept: Value = read(&app, &plan, "").await;
    assert_eq!(kept["issues"][0]["plan_item_id"], json!(draft));

    db::transaction(async |tx| {
        db::query!(tx, "UPDATE mockups SET deleted_at = NULL WHERE id = {mockup}")
            .statement()
            .await?;
        Ok::<_, laravel::Error>(())
    })
    .await
    .expect("a restore");
    let again = [vec![pages[1].clone()], on_second, vec![card]].concat();
    change_board(&app, &plan, again, vec![]).await.assert_ok();

    assert_eq!(read(&app, &plan, "board").await.as_array().expect("items").len(), 6);
}

async fn save_board(app: &Application, plan: &Plan, change: Value) -> Value {
    app.patch(format!("{}/board", plan.url))
        .json(change)
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json()
}

// GIVEN a sticky that one person moved, and that another person then wrote on
// WHEN the first person moves it again and then takes the last move back
// THEN the words of the other person stay each time
// AND once it is deleted, neither a move nor Undo brings it back
#[laravel::test]
async fn a_move_and_its_undo_keep_what_others_changed(app: Application) {
    let plan = a_plan(&app).await;
    let sticky = uuid();
    let at = |x: f64, text: &str| item(sticky, "sticky", json!({ "x": x, "body": { "text": text } }));
    let (start, moved) = (at(0.0, "Old"), at(160.0, "Old"));
    change_board(&app, &plan, vec![at(0.0, "New")], vec![])
        .await
        .assert_ok();
    let back = json!({ "upsert": [start], "remove": [], "was": [moved], "is_undo": true });

    let change = json!({ "upsert": [moved], "remove": [], "was": [start] });
    save_board(&app, &plan, change.clone()).await;
    let after_move = read(&app, &plan, "board").await;
    let undone = save_board(&app, &plan, back.clone()).await;

    assert_eq!(
        (&after_move[0]["x"], &after_move[0]["body"]["text"]),
        (&json!(160.0), &json!("New"))
    );
    assert_eq!(undone["kept"], json!([]));
    let board = read(&app, &plan, "board").await;
    assert_eq!(
        (&board[0]["x"], &board[0]["body"]["text"]),
        (&json!(0.0), &json!("New"))
    );

    let rewritten = json!({ "upsert": [at(0.0, "Mine")], "remove": [], "was": [at(0.0, "Gone")], "is_undo": true });
    assert_eq!(save_board(&app, &plan, rewritten).await["kept"], json!([sticky]));
    assert_eq!(read(&app, &plan, "board").await, board);

    change_board(&app, &plan, vec![], vec![json!(sticky)]).await.assert_ok();
    for late in [change, back] {
        assert_eq!(save_board(&app, &plan, late).await["kept"], json!([sticky]));
    }
    assert_eq!(read(&app, &plan, "board").await, json!([]));
}

// GIVEN a second page that one person added together with the first one, and a note that another person put on it since
// WHEN the first person takes the page back, and then removes it for good
// THEN Undo keeps the page with the note, and the first page with what was on the board before
// AND the removal answers with the note, and with a screen that comes back to its place
#[laravel::test]
async fn undo_of_a_page_keeps_what_others_put_on_it(app: Application) {
    let plan = a_plan(&app).await;
    let mockup = a_screen(&plan).await;
    let [first, loose, page, note, screen] = std::array::from_fn(|_| uuid());
    let added = vec![
        item(first, "page", json!({ "sort_order": 0.0 })),
        item(page, "page", json!({ "sort_order": 1.0 })),
    ];
    let others = vec![
        item(loose, "sticky", json!({})),
        item(note, "sticky", json!({ "page_id": page, "body": { "text": "Theirs" } })),
        item(
            screen,
            "screen",
            json!({ "page_id": page, "mockup_id": mockup, "x": 320.0 }),
        ),
    ];
    let upsert = [added.clone(), others].concat();
    change_board(&app, &plan, upsert, vec![]).await.assert_ok();
    let before = read(&app, &plan, "board").await;

    let undo = json!({ "upsert": [], "remove": [first, page], "was": added, "is_undo": true });
    let kept = save_board(&app, &plan, undo).await["kept"].clone();
    assert_eq!(kept.as_array().map(Vec::len), Some(2));
    assert_eq!(read(&app, &plan, "board").await, before);

    let removed = save_board(&app, &plan, json!({ "upsert": [], "remove": [page] })).await["removed"].clone();
    let left = read(&app, &plan, "board").await;
    assert_eq!(left.as_array().map(Vec::len), Some(2));
    assert!(found(&left, first).is_some() && found(&left, loose).is_some());
    let restore = json!({ "upsert": removed, "remove": [], "is_undo": true });
    save_board(&app, &plan, restore).await;

    let board = read(&app, &plan, "board").await;
    for id in [page, note, screen] {
        assert_eq!(found(&board, id), found(&before, id));
    }
}

// GIVEN a page with a screen, which one person deleted by the page alone and brought back with Undo
// WHEN another person renames the screen and the first one presses Redo
// THEN the screen and its page stay
// AND both go once the screen has its old name again
#[laravel::test]
async fn redo_keeps_a_screen_that_someone_changed(app: Application) {
    let plan = a_plan(&app).await;
    let mockup = a_screen(&plan).await;
    let (page, screen) = (uuid(), uuid());
    let upsert = vec![
        item(page, "page", json!({ "sort_order": 0.0 })),
        item(screen, "screen", json!({ "page_id": page, "mockup_id": mockup })),
    ];
    change_board(&app, &plan, upsert, vec![]).await.assert_ok();
    let before = read(&app, &plan, "board").await;
    let removed = save_board(&app, &plan, json!({ "upsert": [], "remove": [page] })).await["removed"].clone();
    let undo = json!({ "upsert": removed, "remove": [], "is_undo": true });
    save_board(&app, &plan, undo).await;
    let rename = async |name: &str| {
        app.patch(format!("/api/workspaces/acme/mockups/{mockup}"))
            .json(json!({ "name": name }))
            .acting_as(&plan.owner)
            .await
            .assert_ok();
    };
    let redo = json!({ "upsert": [], "remove": [page, screen], "was": removed, "is_undo": true });

    rename("Theirs").await;
    let kept = save_board(&app, &plan, redo.clone()).await["kept"].clone();
    assert_eq!(kept.as_array().map(Vec::len), Some(2));
    let board = read(&app, &plan, "board").await;
    for id in [page, screen] {
        assert_eq!(found(&board, id), found(&before, id));
    }

    rename("Home").await;
    assert_eq!(save_board(&app, &plan, redo).await["kept"], json!([]));
    assert_eq!(read(&app, &plan, "board").await, json!([]));
}

// GIVEN facts of a plan
// WHEN one is edited, pinned, moved, deleted and restored
// THEN each reply lists the facts as they are now
#[laravel::test]
async fn a_fact_is_changed_deleted_and_restored(app: Application) {
    let plan = a_plan(&app).await;
    let fact = uuid();
    let url = format!("{}/facts/{fact}", plan.url);
    app.post(format!("{}/facts", plan.url))
        .json(json!({ "plan_item_id": fact, "kind": "question", "text": "Offline?" }))
        .acting_as(&plan.owner)
        .await
        .assert_ok();

    let changed: Value = app
        .patch(&url)
        .json(json!({ "kind": "decision", "text": "Offline.", "is_pinned": true }))
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(
        (&changed[0]["kind"], &changed[0]["text"], &changed[0]["is_pinned"]),
        (&json!("decision"), &json!("Offline."), &json!(true))
    );
    let deleted: Value = app.delete(&url).acting_as(&plan.owner).await.assert_ok().json();
    assert_eq!(deleted, json!([]));
    let restored: Value = app
        .post(format!("{url}/restore"))
        .json(json!({}))
        .acting_as(&plan.owner)
        .await
        .assert_ok()
        .json();
    assert_eq!(restored, changed);
    assert_eq!(read(&app, &plan, "facts").await, changed);
}

// GIVEN a scratchpad saved by one person
// WHEN a save starts from the older text
// THEN it is refused and the newer text stays
#[laravel::test]
async fn a_save_over_a_newer_scratchpad_is_refused(app: Application) {
    let plan = a_plan(&app).await;
    let save = |text: &str, base: &str| {
        app.put(format!("{}/scratchpad", plan.url))
            .json(json!({ "text": text, "base": base }))
            .acting_as(&plan.owner)
    };

    // The framework trims what it reads, the base too.
    save("First\n", "").await.assert_no_content();
    save("Second\n", "First\n").await.assert_no_content();
    save("Mine", "First\n").await.assert_status(409);

    assert_eq!(read(&app, &plan, "scratchpad").await, json!({ "text": "Second" }));
}

// GIVEN files named by the scratchpad, a reference and a board image of a plan
// WHEN the sweep runs before and after the plan is purged
// THEN they are kept first and swept afterwards
#[laravel::test]
async fn files_of_a_plan_are_kept_until_it_is_purged(app: Application) {
    let _disk = fake_default_disk();
    let plan = a_plan(&app).await;
    let mut files = Vec::new();
    for name in ["note.png", "reference.png", "board.png"] {
        files.push(an_uploaded_file(&app, &plan.owner, name, "image/png", 10).await);
    }
    let text = format!("![a](file:{})", id_of(&files[0], "file_id"));
    app.put(format!("{}/scratchpad", plan.url))
        .json(json!({ "text": text, "base": "" }))
        .acting_as(&plan.owner)
        .await
        .assert_no_content();
    app.post(format!("{}/references", plan.url))
        .json(json!({ "file_id": files[1]["file_id"] }))
        .acting_as(&plan.owner)
        .await
        .assert_created();
    let image = item(uuid(), "image", json!({ "file_id": files[2]["file_id"] }));
    change_board(&app, &plan, vec![image], vec![]).await.assert_ok();

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    for file in &files {
        assert!(file_with_id(file).await.deleted_at.is_none(), "{}", file["name"]);
    }

    db::table("plans")
        .filter(db::col("id").eq(plan.plan_id))
        .delete()
        .await
        .expect("a purge");
    app.travel(50.hours());
    sweep_files().await.expect("a sweep");
    sweep_files().await.expect("a sweep");
    for file in &files {
        let row = File::find(id_of(file, "file_id")).await.expect("a query");
        if let Some(row) = row {
            assert!(row.deleted_at.is_some(), "{}", row.name);
            purge_file(row, laravel::now().plus(1.hour()).timestamp())
                .await
                .expect("a purge");
        }
    }
}

// GIVEN an image on a board of project WEB, one on a board of PAY, and a key limited to PAY
// WHEN the key puts each on the board of PAY, and adds the first as a reference
// THEN it gets only the image that this board already shows
#[laravel::test]
async fn a_limited_key_takes_no_image_of_another_project(app: Application) {
    let _disk = fake_default_disk();
    let plan = a_plan(&app).await;
    let web = a_project(&app, "acme", &plan.owner, "WEB").await;
    let other = another_plan(&app, plan.owner.clone(), web).await;
    let key: Value = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write", "project_ids": [plan.project["project_id"]] }))
        .acting_as(&plan.owner)
        .await
        .assert_created()
        .json();
    let bearer = format!("Bearer {}", key["token"].as_str().expect("a token"));
    let hidden = an_uploaded_file(&app, &plan.owner, "web.png", "image/png", 10).await;
    let shown = an_uploaded_file(&app, &plan.owner, "pay.png", "image/png", 10).await;
    let image = |file: &Value| item(uuid(), "image", json!({ "file_id": file["file_id"] }));
    change_board(&app, &other, vec![image(&hidden)], vec![])
        .await
        .assert_ok();
    change_board(&app, &plan, vec![image(&shown)], vec![]).await.assert_ok();
    let put = async |file: &Value| {
        app.patch(format!("{}/board", plan.url))
            .json(json!({ "upsert": [image(file)], "remove": [] }))
            .header("Authorization", &bearer)
            .await
    };

    put(&hidden).await.assert_unprocessable();
    app.post(format!("{}/references", plan.url))
        .json(json!({ "file_id": hidden["file_id"] }))
        .header("Authorization", &bearer)
        .await
        .assert_unprocessable();
    put(&shown).await.assert_ok();
}

// GIVEN a plan of one workspace
// WHEN a person outside it calls the routes of its tabs
// THEN each answers Not found
#[laravel::test]
async fn an_outsider_reaches_no_tab_of_a_plan(app: Application) {
    let plan = a_plan(&app).await;
    let stranger = a_user("stranger@example.com").await;
    let (url, id) = (&plan.url, uuid());
    let answers = [
        app.get(format!("{url}/board")),
        app.patch(format!("{url}/board"))
            .json(json!({ "upsert": [], "remove": [] })),
        app.get(format!("{url}/facts")),
        app.post(format!("{url}/facts"))
            .json(json!({ "plan_item_id": id, "kind": "risk", "text": "No" })),
        app.patch(format!("{url}/facts/{id}")).json(json!({ "text": "No" })),
        app.delete(format!("{url}/facts/{id}")),
        app.post(format!("{url}/facts/{id}/restore")).json(json!({})),
        app.get(format!("{url}/scratchpad")),
        app.put(format!("{url}/scratchpad"))
            .json(json!({ "text": "No", "base": "" })),
        app.get(format!("{url}/references")),
        app.post(format!("{url}/references"))
            .json(json!({ "url": "https://example.com", "name": "No" })),
        app.patch(format!("{url}/references/{id}"))
            .json(json!({ "name": "No" })),
        app.delete(format!("{url}/references/{id}")),
    ];

    for request in answers {
        request.acting_as(&stranger).await.assert_not_found();
    }
}
