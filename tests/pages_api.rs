#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_workspace_with_member, an_api_key};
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

fn titles(pages: &[Value]) -> Vec<&str> {
    pages
        .iter()
        .map(|page| page["title"].as_str().expect("a title"))
        .collect()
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

// AC-9
// GIVEN a member
// WHEN a page is made with an icon that is not one emoji, a 256-char title and a 100 001-char body
// THEN each reply is 422 naming its field and no page is stored
// AND one emoji, a 255-char title and a 100 000-char body are accepted, and the same limits hold on edit
#[laravel::test]
async fn bad_page_input_stores_nothing(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let cases = [
        (json!({ "icon": "ab" }), "icon"),
        (json!({ "title": "x".repeat(TITLE_LIMIT + 1) }), "title"),
        (json!({ "title": "Ac\u{202E}me" }), "title"),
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
        json!({ "title": "x".repeat(TITLE_LIMIT), "body": "x".repeat(BODY_LIMIT), "icon": "📦" }),
    )
    .await;
    assert_eq!(page["icon"], "📦");
    for (change, field) in [
        (json!({ "icon": "ab" }), "icon"),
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
    app.patch(&url)
        .json(json!({ "full_width": true }))
        .acting_as(user)
        .await
        .assert_not_found();
    app.delete(&url).acting_as(user).await.assert_not_found();
    for path in ["restore", "discard", "duplicate"] {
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

// N-AC-2, N-AC-4
// GIVEN a page "Handbook" and a member
// WHEN the member creates "SSO" and "On-call" under it by parent_id, then drops "On-call" first
// THEN each create is 201 with the parent, the ancestors and the home of "Handbook"
// AND the drop answers 200 with the same version and updated time
// AND the list carries parent_id and a sort_order that puts "On-call" before "SSO"
#[laravel::test]
async fn a_member_adds_subpages_and_drops_one_first(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let handbook = a_page(&app, &member, json!({ "title": "Handbook" })).await;
    let sso = a_page(
        &app,
        &member,
        json!({ "title": "SSO", "parent_id": handbook["page_id"] }),
    )
    .await;
    let on_call = a_page(
        &app,
        &member,
        json!({ "title": "On-call", "parent_id": handbook["page_id"] }),
    )
    .await;

    let dropped: Value = app
        .patch(page_url("acme", &on_call))
        .json(json!({ "after_page_id": null }))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(sso["parent_id"], handbook["page_id"]);
    assert_eq!(on_call["ancestors"][0]["page_id"], handbook["page_id"]);
    assert_eq!(on_call["home"], "wiki");
    assert_eq!(
        (&dropped["version"], &dropped["updated_at"]),
        (&on_call["version"], &on_call["updated_at"])
    );
    let list = the_list(&app, &member, "").await;
    let position = |title: &str| {
        list.iter()
            .find(|page| page["title"] == title)
            .and_then(|page| page["sort_order"].as_f64())
            .expect("a sort order")
    };
    assert!(position("On-call") < position("SSO"));
    assert_eq!(
        the_page(&app, &member, &handbook).await["children"][0]["title"],
        "On-call"
    );
}

// N-AC-1, N-AC-5, N-AC-9
// GIVEN pages A > A1, a page B, and a page of workspace "globex"
// WHEN a member of "acme" creates under the "globex" page, moves A under A1, and places B after A1 and after the "globex" page
// THEN each reply is 422 with its message on its field
// AND nothing changes
#[laravel::test]
async fn bad_parents_and_neighbors_are_unprocessable_and_change_nothing(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let bob = a_user("bob@example.com").await;
    a_workspace(&bob, "globex").await;
    let foreign: Value = app
        .post(pages_url("globex"))
        .json(json!({ "title": "Foreign" }))
        .acting_as(&bob)
        .await
        .assert_created()
        .json();
    let a = a_page(&app, &member, json!({ "title": "A" })).await;
    let a1 = a_page(&app, &member, json!({ "title": "A1", "parent_id": a["page_id"] })).await;
    let b = a_page(&app, &member, json!({ "title": "B" })).await;
    let before = last_sync_id(&workspace).await;

    let attempts = [
        (
            app.post(pages_url("acme"))
                .json(json!({ "title": "X", "parent_id": foreign["page_id"] }))
                .acting_as(&member)
                .await,
            "parent_id",
            "Pick a page in this workspace.",
        ),
        (
            app.patch(page_url("acme", &a))
                .json(json!({ "parent_id": a1["page_id"] }))
                .acting_as(&member)
                .await,
            "parent_id",
            "A page cannot move under itself or its subpages.",
        ),
        (
            app.patch(page_url("acme", &b))
                .json(json!({ "after_page_id": a1["page_id"] }))
                .acting_as(&member)
                .await,
            "after_page_id",
            "Pick a page beside this one.",
        ),
        (
            app.patch(page_url("acme", &b))
                .json(json!({ "after_page_id": foreign["page_id"] }))
                .acting_as(&member)
                .await,
            "after_page_id",
            "Pick a page beside this one.",
        ),
    ];

    for (response, field, message) in attempts {
        let body: Value = response.assert_unprocessable().assert_invalid(&[field]).json();
        assert!(body.to_string().contains(message), "{body}");
    }
    assert_eq!(last_sync_id(&workspace).await, before);
    app.assert_database_count("pages", 4).await;
}

async fn duplicate_of(app: &Application, member: &User, page: &Value) -> Value {
    app.post(format!("{}/duplicate", page_url("acme", page)))
        .acting_as(member)
        .await
        .assert_created()
        .json()
}

// GIVEN a page "Handbook" with subpages "X", "Y" and "Z", where "Y" has an icon, a body, full width and a subpage "Y1"
// WHEN a member duplicates "Y"
// THEN the reply is 201 with the title "Y (copy)", the icon, the body, full_width and the parent of "Y"
// AND "Handbook" lists X, Y, Y (copy), Z in that order
// AND the copy has no subpages and the workspace holds one new page
#[laravel::test]
async fn a_duplicate_copies_the_page_right_after_the_original(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let handbook = a_page(&app, &member, json!({ "title": "Handbook" })).await;
    let parent_id = &handbook["page_id"];
    a_page(&app, &member, json!({ "title": "X", "parent_id": parent_id })).await;
    let y = a_page(
        &app,
        &member,
        json!({ "title": "Y", "parent_id": parent_id, "icon": "📘", "body": "Steps" }),
    )
    .await;
    a_page(&app, &member, json!({ "title": "Z", "parent_id": parent_id })).await;
    a_page(&app, &member, json!({ "title": "Y1", "parent_id": y["page_id"] })).await;
    app.patch(page_url("acme", &y))
        .json(json!({ "full_width": true }))
        .acting_as(&member)
        .await
        .assert_ok();

    let copy = duplicate_of(&app, &member, &y).await;

    assert_eq!(copy["title"], "Y (copy)");
    assert_eq!(copy["icon"], "📘");
    assert_eq!(copy["body"], "Steps");
    assert_eq!(copy["full_width"], true);
    assert_eq!(copy["parent_id"], *parent_id);
    assert_eq!(copy["children"], json!([]));
    let siblings = the_page(&app, &member, &handbook).await["children"].clone();
    let sibling_titles: Vec<&str> = siblings
        .as_array()
        .expect("children")
        .iter()
        .map(|child| child["title"].as_str().expect("a title"))
        .collect();
    assert_eq!(sibling_titles, ["X", "Y", "Y (copy)", "Z"]);
    app.assert_database_count("pages", 6).await;
}
