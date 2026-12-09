#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::pages::PAGE_ICONS;
use app::models::User;
use http::{a_file_row, a_project, a_workspace_with_member, an_api_key, fake_default_disk};
use laravel::db;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::{Value, json};

const TITLE_LIMIT: usize = 255;
const BODY_LIMIT: usize = 100_000;

fn pages_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/pages")
}

fn page_url(slug: &str, page: &Value) -> String {
    format!("{}/{}", pages_url(slug), page["page_id"].as_str().expect("a page id"))
}

async fn a_page(app: &Application, user: &User, body: Value) -> Value {
    app.post(pages_url("acme"))
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn the_page(app: &Application, user: &User, page: &Value) -> Value {
    app.get(page_url("acme", page)).acting_as(user).await.assert_ok().json()
}

async fn the_list(app: &Application, user: &User, query: &str) -> Vec<Value> {
    let pages: Value = app
        .get(format!("{}?{query}", pages_url("acme")))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    pages.as_array().expect("pages").clone()
}

async fn favorite_titles(app: &Application, user: &User) -> Vec<String> {
    let list: Value = app
        .get("/api/workspaces/acme/favorites")
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    list.as_array()
        .expect("favorites")
        .iter()
        .map(|page| page["title"].as_str().expect("a title").to_owned())
        .collect()
}

fn titles(pages: &[Value]) -> Vec<&str> {
    pages
        .iter()
        .map(|page| page["title"].as_str().expect("a title"))
        .collect()
}

// AC-1
// GIVEN a project MOB with no pages
// WHEN a member opens its index page twice, then the Wiki's
// THEN the first read makes one empty "Index" page of home MOB and the second returns the same page
// AND the second read changes nothing and the Wiki gets its own index page
// AND an unknown project is 404
#[laravel::test]
async fn a_home_opens_with_one_empty_index_page(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let index_url = format!("{}/index", pages_url("acme"));
    let project_id = project["project_id"].as_str().expect("a project id");

    let first: Value = app
        .get(format!("{index_url}?project_id={project_id}"))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let before = last_sync_id(&workspace).await;
    let second: Value = app
        .get(format!("{index_url}?project_id={project_id}"))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let wiki: Value = app.get(&index_url).acting_as(&member).await.assert_ok().json();

    assert_eq!(first["title"], "Index");
    assert_eq!(first["body"], "");
    assert_eq!(first["home"], "MOB");
    assert_eq!(first["is_index"], true);
    assert_eq!(first["version"], 1);
    assert_eq!(second, first);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
    assert_eq!(wiki["home"], "wiki");
    assert_eq!(wiki["project_id"], Value::Null);
    assert_ne!(wiki["page_id"], first["page_id"]);
    app.assert_database_count("pages", 2).await;
    app.get(format!("{index_url}?project_id={}", uuid()))
        .acting_as(&member)
        .await
        .assert_not_found();
}

// AC-2
// GIVEN a member who made a blank page, a page made with a title, and a colleague
// WHEN the colleague discards the blank page, then the member discards both
// THEN the blank page survives the colleague and is gone after its author's discard
// AND the titled page was never discardable and stays
#[laravel::test]
async fn only_the_author_discards_a_blank_page(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let blank = a_page(&app, &member, json!({})).await;
    let titled = a_page(&app, &member, json!({ "title": "Runbook" })).await;

    assert_eq!(blank["title"], "Untitled");
    assert_eq!(blank["body"], "");
    assert_eq!(blank["discardable"], true);
    assert_eq!(titled["discardable"], false);
    app.post(format!("{}/discard", page_url("acme", &blank)))
        .acting_as(&colleague)
        .await
        .assert_no_content();
    app.assert_database_count("pages", 2).await;
    app.post(format!("{}/discard", page_url("acme", &blank)))
        .acting_as(&member)
        .await
        .assert_no_content();
    app.post(format!("{}/discard", page_url("acme", &titled)))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.get(page_url("acme", &blank))
        .acting_as(&member)
        .await
        .assert_not_found();
    assert_eq!(the_page(&app, &member, &titled).await["title"], "Runbook");
}

// AC-3
// GIVEN a page at version 1
// WHEN a member reads it with known_version 1, then saves a new body with base_version 1
// THEN the first read has a null body and the save returns the whole page at version 2
// AND a read with known_version 1 now returns the body
#[laravel::test]
async fn a_known_version_gets_no_body(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let page = a_page(&app, &member, json!({ "title": "Runbook", "body": "one" })).await;

    let known: Value = app
        .get(format!("{}?known_version=1", page_url("acme", &page)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let saved: Value = app
        .patch(page_url("acme", &page))
        .json(json!({ "body": "two", "base_version": 1 }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let stale: Value = app
        .get(format!("{}?known_version=1", page_url("acme", &page)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(known["body"], Value::Null);
    assert_eq!(saved["body"], "two");
    assert_eq!(saved["version"], 2);
    assert_eq!(stale["body"], "two");
}

// AC-4
// GIVEN two members who opened a page at version 1
// WHEN the first saves "A" with base_version 1, then the second saves "B" with base_version 1
// THEN the second gets 409 with the message, version 2 and body "A", and the stored body stays "A"
// AND a save with a body and no base_version is 422 on base_version
#[laravel::test]
async fn a_stale_body_save_conflicts_and_writes_nothing(app: Application) {
    let (workspace, first) = a_workspace_with_member().await;
    let second = a_user("second@example.com").await;
    join(&workspace, &second, "member").await;
    let page = a_page(&app, &first, json!({ "title": "Runbook" })).await;
    app.patch(page_url("acme", &page))
        .json(json!({ "body": "A", "base_version": 1 }))
        .acting_as(&first)
        .await
        .assert_ok();
    let before = last_sync_id(&workspace).await;

    let conflict: Value = app
        .patch(page_url("acme", &page))
        .json(json!({ "body": "B", "base_version": 1 }))
        .acting_as(&second)
        .await
        .assert_status(409)
        .json();
    app.patch(page_url("acme", &page))
        .json(json!({ "body": "B" }))
        .acting_as(&second)
        .await
        .assert_unprocessable()
        .assert_invalid(&["base_version"]);

    assert_eq!(
        conflict,
        json!({ "message": "This page changed since you opened it.", "version": 2, "body": "A" })
    );
    assert_eq!(the_page(&app, &second, &page).await["body"], "A");
    assert_eq!(last_sync_id(&workspace).await, before);
}

// AC-5
// GIVEN a page and a member
// WHEN the member trashes it, reads it, edits it, restores it, then deletes it forever before and after trashing
// THEN trashed, it leaves the live list, shows in the trashed list and reads with deleted_at
// AND an edit of a trashed page and a forever-delete of a live page are 422
// AND a restore returns the page to the live list and a forever-delete removes the row
#[laravel::test]
async fn a_trashed_page_can_be_restored_or_deleted_forever(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let page = a_page(&app, &member, json!({ "title": "Runbook" })).await;

    app.delete(page_url("acme", &page))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert!(the_list(&app, &member, "").await.is_empty());
    assert_eq!(titles(&the_list(&app, &member, "trashed=true").await), ["Runbook"]);
    assert_ne!(the_page(&app, &member, &page).await["deleted_at"], Value::Null);
    app.patch(page_url("acme", &page))
        .json(json!({ "title": "Late" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["page"]);
    let restored: Value = app
        .post(format!("{}/restore", page_url("acme", &page)))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(restored["deleted_at"], Value::Null);
    assert_eq!(titles(&the_list(&app, &member, "").await), ["Runbook"]);
    app.delete(format!("{}/forever", page_url("acme", &page)))
        .header("Accept", "application/json")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["page"]);

    app.delete(page_url("acme", &page))
        .acting_as(&member)
        .await
        .assert_no_content();
    app.delete(format!("{}/forever", page_url("acme", &page)))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.assert_database_count("pages", 0).await;
}

// AC-5
// GIVEN the index page of the Wiki
// WHEN a member trashes it or moves it to a project
// THEN each reply is 422 and the page stays live in the Wiki
#[laravel::test]
async fn the_index_page_cannot_be_trashed_or_moved(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let index: Value = app
        .get(format!("{}/index", pages_url("acme")))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    app.delete(page_url("acme", &index))
        .header("Accept", "application/json")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["page"]);
    app.patch(page_url("acme", &index))
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_id"]);

    let kept = the_page(&app, &member, &index).await;
    assert_eq!(kept["home"], "wiki");
    assert_eq!(kept["deleted_at"], Value::Null);
}

// AC-7
// GIVEN a page in MOB that a member starred
// WHEN the member moves it to the Wiki, back to MOB, and to an unknown project
// THEN the page keeps its id and favorite, its home changes each time and the unknown project is 422 on project_id
#[laravel::test]
async fn moving_a_page_changes_only_its_home(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let page = a_page(
        &app,
        &member,
        json!({ "title": "Runbook", "project_id": project["project_id"] }),
    )
    .await;
    app.put(format!("{}/favorite", page_url("acme", &page)))
        .acting_as(&member)
        .await
        .assert_no_content();

    let wiki: Value = app
        .patch(page_url("acme", &page))
        .json(json!({ "project_id": null }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let back: Value = app
        .patch(page_url("acme", &page))
        .json(json!({ "project_id": project["project_id"] }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    app.patch(page_url("acme", &page))
        .json(json!({ "project_id": uuid() }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_id"]);

    assert_eq!(wiki["page_id"], page["page_id"]);
    assert_eq!(wiki["home"], "wiki");
    assert_eq!(wiki["project_id"], Value::Null);
    assert_eq!(back["home"], "MOB");
    assert_eq!(back["version"], 1);
    let favorites: Value = app
        .get("/api/workspaces/acme/favorites")
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    assert_eq!(favorites[0]["page_id"], page["page_id"]);
    app.post(pages_url("acme"))
        .json(json!({ "project_id": uuid() }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_id"]);
}

// AC-8
// GIVEN two pages and two members
// WHEN the first member stars the first page, then the second, and a colleague lists favorites
// THEN the first member sees both in starred order and the colleague sees none
// AND unstarring removes a page from the list and a trashed favorite is hidden
#[laravel::test]
async fn favorites_are_personal_and_keep_the_order_starred(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let first = a_page(&app, &member, json!({ "title": "Runbook" })).await;
    let second = a_page(&app, &member, json!({ "title": "Roadmap" })).await;
    for page in [&first, &second] {
        app.put(format!("{}/favorite", page_url("acme", page)))
            .acting_as(&member)
            .await
            .assert_no_content();
    }

    assert_eq!(favorite_titles(&app, &member).await, ["Runbook", "Roadmap"]);
    assert!(favorite_titles(&app, &colleague).await.is_empty());
    app.delete(format!("{}/favorite", page_url("acme", &first)))
        .acting_as(&member)
        .await
        .assert_no_content();
    assert_eq!(favorite_titles(&app, &member).await, ["Roadmap"]);
    app.delete(page_url("acme", &second))
        .acting_as(&member)
        .await
        .assert_no_content();
    assert!(favorite_titles(&app, &member).await.is_empty());
}

// AC-9
// GIVEN a member
// WHEN a page is made with an icon outside the list, a 256-char title and a 100 001-char body
// THEN each reply is 422 naming its field and no page is stored
// AND a listed icon, a 255-char title and a 100 000-char body are accepted, and the same limits hold on edit
#[laravel::test]
async fn bad_page_input_stores_nothing(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let cases = [
        (json!({ "icon": "🍕" }), "icon"),
        (json!({ "title": "x".repeat(TITLE_LIMIT + 1) }), "title"),
        (json!({ "body": "x".repeat(BODY_LIMIT + 1) }), "body"),
    ];

    for (body, field) in cases {
        app.post(pages_url("acme"))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_empty("pages").await;
    let page = a_page(
        &app,
        &member,
        json!({ "title": "x".repeat(TITLE_LIMIT), "body": "x".repeat(BODY_LIMIT), "icon": PAGE_ICONS[17] }),
    )
    .await;
    assert_eq!(page["icon"], "📦");
    for (change, field) in [
        (json!({ "icon": "🍕" }), "icon"),
        (json!({ "title": "x".repeat(TITLE_LIMIT + 1) }), "title"),
        (json!({ "title": "" }), "title"),
        (json!({ "body": "x".repeat(BODY_LIMIT + 1), "base_version": 1 }), "body"),
    ] {
        app.patch(page_url("acme", &page))
            .json(change)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    assert_eq!(the_page(&app, &member, &page).await["version"], 1);
}

// AC-10
// GIVEN a page that names an uploaded file
// WHEN the uploader deletes the file
// THEN the reply is 204 and the file row is gone
#[laravel::test]
async fn a_member_deletes_a_file_a_page_owns(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let page = a_page(
        &app,
        &member,
        json!({ "title": "Runbook", "body": format!("![a](file:{})", file.id) }),
    )
    .await;
    let file_id = file.id;
    let owner = db::query!("SELECT page_id FROM files WHERE id = {file_id}")
        .scalar::<Uuid>()
        .await
        .expect("a query");
    assert_eq!(
        owner.map(|id| id.to_string()),
        page["page_id"].as_str().map(str::to_owned)
    );

    app.delete(format!("/api/workspaces/acme/files/{file_id}"))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.assert_database_count("files", 0).await;
}

async fn assert_page_unreachable(app: &Application, user: &User, slug: &str, page: &Value) {
    let url = page_url(slug, page);
    app.get(&url).acting_as(user).await.assert_not_found();
    app.patch(&url)
        .json(json!({ "title": "Mine" }))
        .acting_as(user)
        .await
        .assert_not_found();
    app.patch(&url)
        .json(json!({ "project_id": null }))
        .acting_as(user)
        .await
        .assert_not_found();
    app.delete(&url).acting_as(user).await.assert_not_found();
    for path in ["restore", "discard"] {
        app.post(format!("{url}/{path}"))
            .acting_as(user)
            .await
            .assert_not_found();
    }
    app.delete(format!("{url}/forever"))
        .acting_as(user)
        .await
        .assert_not_found();
    app.put(format!("{url}/favorite"))
        .acting_as(user)
        .await
        .assert_not_found();
    app.delete(format!("{url}/favorite"))
        .acting_as(user)
        .await
        .assert_not_found();
}

// AC-20
// GIVEN a page of workspace acme, a member of workspace beta, and a disabled member of acme
// WHEN each reads, edits, moves, stars, trashes, restores, discards or deletes it, through either slug
// THEN every reply is 404 and nothing changes in either workspace
// AND beta's own list holds none of acme's pages
#[laravel::test]
async fn another_workspaces_member_cannot_reach_a_page(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let page = a_page(&app, &member, json!({ "title": "Runbook" })).await;
    let outsider = a_user("outsider@example.com").await;
    let other = a_workspace(&outsider, "beta").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let before = (last_sync_id(&workspace).await, last_sync_id(&other).await);

    for (user, slug) in [(&outsider, "acme"), (&outsider, "beta"), (&disabled, "acme")] {
        assert_page_unreachable(&app, user, slug, &page).await;
    }

    app.get(pages_url("acme")).acting_as(&outsider).await.assert_not_found();
    app.get(pages_url("beta"))
        .acting_as(&outsider)
        .await
        .assert_ok()
        .assert_json(json!([]));
    assert_eq!(the_page(&app, &member, &page).await["title"], "Runbook");
    assert_eq!((last_sync_id(&workspace).await, last_sync_id(&other).await), before);
}

// AC-20
// GIVEN a read-only API key
// WHEN it reads a page and the list, then creates, edits, trashes and stars
// THEN the reads are 200 and each write is 403 with nothing changed
#[laravel::test]
async fn a_read_only_token_cannot_write_pages(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let page = a_page(&app, &member, json!({ "title": "Runbook" })).await;
    let token = an_api_key(&app, &member, "read").await;

    app.get(pages_url("acme")).token(&token).await.assert_ok();
    app.get(page_url("acme", &page)).token(&token).await.assert_ok();
    app.post(pages_url("acme"))
        .token(&token)
        .json(json!({ "title": "Late" }))
        .await
        .assert_forbidden();
    app.patch(page_url("acme", &page))
        .token(&token)
        .json(json!({ "title": "Late" }))
        .await
        .assert_forbidden();
    app.delete(page_url("acme", &page))
        .token(&token)
        .await
        .assert_forbidden();
    app.put(format!("{}/favorite", page_url("acme", &page)))
        .token(&token)
        .await
        .assert_forbidden();

    assert_eq!(titles(&the_list(&app, &member, "").await), ["Runbook"]);
}
