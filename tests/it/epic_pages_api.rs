use crate::common::roster;

use crate::common::http;

use app::models::User;
use http::{a_project, a_workspace_with_member, an_api_key};
use laravel::str::uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, last_sync_id, logged_kinds};
use serde_json::{Value, json};

fn id(value: &Value, key: &str) -> String {
    value[key].as_str().expect("an id").to_owned()
}

fn epic_pages_url(slug: &str, project: &Value, epic: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/epics/{}/pages",
        id(project, "project_id"),
        id(epic, "epic_id")
    )
}

fn epic_page_url(slug: &str, project: &Value, epic: &Value, page: &Value) -> String {
    format!("{}/{}", epic_pages_url(slug, project, epic), id(page, "page_id"))
}

async fn an_epic(app: &Application, user: &User, project: &Value, title: &str) -> Value {
    app.post(format!(
        "/api/workspaces/acme/projects/{}/epics",
        id(project, "project_id")
    ))
    .json(json!({ "title": title, "hue": "teal" }))
    .acting_as(user)
    .await
    .assert_created()
    .json()
}

async fn a_page(app: &Application, user: &User, project: Option<&Value>, title: &str) -> Value {
    let project_id = project.map(|project| id(project, "project_id"));
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": title, "project_id": project_id }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn attach(app: &Application, user: &User, project: &Value, epic: &Value, page: &Value) {
    app.put(epic_page_url("acme", project, epic, page))
        .acting_as(user)
        .await
        .assert_no_content();
}

async fn detach(app: &Application, user: &User, project: &Value, epic: &Value, page: &Value) {
    app.delete(epic_page_url("acme", project, epic, page))
        .acting_as(user)
        .await
        .assert_no_content();
}

async fn attached_titles(app: &Application, user: &User, project: &Value, epic: &Value) -> Vec<String> {
    let pages: Value = app
        .get(epic_pages_url("acme", project, epic))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    pages
        .as_array()
        .expect("pages")
        .iter()
        .map(|page| id(page, "title"))
        .collect()
}

async fn page_epic_titles(app: &Application, user: &User, page: &Value) -> Vec<String> {
    let detail: Value = app
        .get(format!("/api/workspaces/acme/pages/{}", id(page, "page_id")))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    detail["epics"]
        .as_array()
        .expect("epics")
        .iter()
        .map(|epic| id(epic, "title"))
        .collect()
}

// AC-16
// GIVEN epic E of project MOB, a Wiki page and a PAY page
// WHEN a member attaches both, the Wiki page twice, then trashes the PAY page
// THEN the list holds both in the order added, once each, and each page's epics lists E
// AND the trashed page stays listed with deleted_at
#[laravel::test]
async fn a_member_attaches_pages_of_any_home_to_an_epic(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let epic = an_epic(&app, &member, &mobile, "Offline sync").await;
    let wiki_page = a_page(&app, &member, None, "Runbook").await;
    let payments_page = a_page(&app, &member, Some(&payments), "Ledger").await;

    attach(&app, &member, &mobile, &epic, &wiki_page).await;
    attach(&app, &member, &mobile, &epic, &payments_page).await;
    attach(&app, &member, &mobile, &epic, &wiki_page).await;

    assert_eq!(
        attached_titles(&app, &member, &mobile, &epic).await,
        ["Runbook", "Ledger"]
    );
    assert_eq!(page_epic_titles(&app, &member, &wiki_page).await, ["Offline sync"]);
    assert_eq!(page_epic_titles(&app, &member, &payments_page).await, ["Offline sync"]);
    app.assert_database_count("epic_pages", 2).await;
    assert_eq!(
        logged_kinds(&workspace, "epic.page").await,
        ["epic.page_added", "epic.page_added"]
    );

    app.delete(format!("/api/workspaces/acme/pages/{}", id(&payments_page, "page_id")))
        .acting_as(&member)
        .await
        .assert_no_content();
    let listed: Value = app
        .get(epic_pages_url("acme", &mobile, &epic))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();

    assert_eq!(listed[1]["title"], "Ledger");
    assert!(listed[1]["deleted_at"].is_string());
}

// AC-16
// GIVEN epic E with a Wiki page and a PAY page attached
// WHEN a member detaches the Wiki page, then deletes E
// THEN detaching removes only the link and deleting E clears the other page's epics
// AND both pages survive and the delete moves the workspace sync id by one
#[laravel::test]
async fn detaching_keeps_the_page_and_deleting_the_epic_clears_its_pages(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, &member, &mobile, "Offline sync").await;
    let wiki_page = a_page(&app, &member, None, "Runbook").await;
    let mobile_page = a_page(&app, &member, Some(&mobile), "Ledger").await;
    attach(&app, &member, &mobile, &epic, &wiki_page).await;
    attach(&app, &member, &mobile, &epic, &mobile_page).await;

    detach(&app, &member, &mobile, &epic, &wiki_page).await;
    detach(&app, &member, &mobile, &epic, &wiki_page).await;
    assert_eq!(logged_kinds(&workspace, "epic.page_removed").await.len(), 1);

    assert_eq!(attached_titles(&app, &member, &mobile, &epic).await, ["Ledger"]);
    assert!(page_epic_titles(&app, &member, &wiki_page).await.is_empty());
    app.assert_database_count("pages", 2).await;

    let before = last_sync_id(&workspace).await;
    app.delete(format!(
        "/api/workspaces/acme/projects/{}/epics/{}",
        id(&mobile, "project_id"),
        id(&epic, "epic_id")
    ))
    .acting_as(&member)
    .await
    .assert_no_content();

    assert!(page_epic_titles(&app, &member, &mobile_page).await.is_empty());
    app.assert_database_count("epic_pages", 1).await;
    app.assert_database_count("pages", 2).await;
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

// AC-20
// GIVEN epic E of MOB in workspace acme, a page of acme, and a member of workspace beta with its own page
// WHEN beta's member lists, attaches or detaches under acme's epic or page, and acme's member attaches beta's page,
//      an unknown page, or an epic under another project's path
// THEN every reply is 404 and no row is written
#[laravel::test]
async fn an_epic_or_page_of_another_workspace_is_not_found(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let epic = an_epic(&app, &member, &mobile, "Offline sync").await;
    let page = a_page(&app, &member, None, "Runbook").await;
    let outsider = a_user("outsider@example.com").await;
    let other = a_workspace(&outsider, "beta").await;
    let foreign: Value = app
        .post("/api/workspaces/beta/pages")
        .json(json!({ "title": "Theirs" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    let before = (last_sync_id(&workspace).await, last_sync_id(&other).await);

    for slug in ["acme", "beta"] {
        let url = epic_pages_url(slug, &mobile, &epic);
        app.get(&url).acting_as(&outsider).await.assert_not_found();
        app.put(format!("{url}/{}", id(&page, "page_id")))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.delete(format!("{url}/{}", id(&page, "page_id")))
            .acting_as(&outsider)
            .await
            .assert_not_found();
    }
    app.put(epic_page_url("acme", &mobile, &epic, &foreign))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.put(epic_page_url("acme", &mobile, &epic, &json!({ "page_id": uuid() })))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.put(epic_page_url("acme", &payments, &epic, &page))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(epic_pages_url("acme", &payments, &epic))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_count("epic_pages", 0).await;
    assert_eq!((last_sync_id(&workspace).await, last_sync_id(&other).await), before);
}

// AC-20
// GIVEN a read-only API key, an epic and a page
// WHEN it lists the epic's pages, then attaches and detaches
// THEN the list is 200 and each write is 403 with nothing attached
#[laravel::test]
async fn a_read_only_token_cannot_attach_pages(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&app, &member, &mobile, "Offline sync").await;
    let page = a_page(&app, &member, None, "Runbook").await;
    let token = an_api_key(&app, &member, "read").await;

    app.get(epic_pages_url("acme", &mobile, &epic))
        .token(&token)
        .await
        .assert_ok();
    app.put(epic_page_url("acme", &mobile, &epic, &page))
        .token(&token)
        .await
        .assert_forbidden();
    app.delete(epic_page_url("acme", &mobile, &epic, &page))
        .token(&token)
        .await
        .assert_forbidden();

    app.assert_database_count("epic_pages", 0).await;
}
