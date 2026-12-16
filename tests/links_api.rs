#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::links::LINKS_PER_BODY;
use app::models::{Epic, Hue, User, Workspace};
use http::{a_comment, a_project, a_workspace_with_member, an_issue, issue_url, issues_url};
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled};
use serde_json::{Value, json};

fn pages_url() -> &'static str {
    "/api/workspaces/acme/pages"
}

fn id_of(value: &Value, field: &str) -> Uuid {
    value[field].as_str().expect("an id").parse().expect("a uuid")
}

async fn a_page(app: &Application, user: &User, project: Option<&Value>, title: &str, body: &str) -> Value {
    let project_id = project.map(|project| project["project_id"].clone());
    app.post(pages_url())
        .json(json!({ "project_id": project_id, "title": title, "body": body }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn an_epic(workspace: &Workspace, project: &Value, title: &str) -> Epic {
    create!(Epic {
        workspace_id: workspace.id,
        project_id: id_of(project, "project_id"),
        title,
        hue: Hue::Green
    })
    .await
    .expect("an epic")
}

async fn read(app: &Application, user: &User, url: impl Into<String>) -> Value {
    app.get(url.into()).acting_as(user).await.assert_ok().json()
}

fn titles(list: &Value) -> Vec<&str> {
    list.as_array()
        .expect("a list")
        .iter()
        .map(|item| item["title"].as_str().expect("a title"))
        .collect()
}

fn token(page: &Value) -> String {
    format!("[[page:{}]]", page["page_id"].as_str().expect("an id"))
}

fn ids_query(ids: &[Uuid]) -> String {
    let joined: Vec<String> = ids.iter().map(Uuid::to_string).collect();
    format!("/api/workspaces/acme/link-targets?ids={}", joined.join(","))
}

// AC-12
// GIVEN a MOB page, a Wiki page, a trashed page, an epic, and a page and an epic of "globex"
// WHEN a member of "acme" asks for their ids and an unknown id
// THEN the four of "acme" come back with their home and state, and nothing of "globex"
// AND a renamed page comes back under its new title
// AND a purged page and an empty ids list come back as nothing
#[laravel::test]
async fn link_targets_answer_the_pages_and_epics_of_the_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mob = a_project(&app, "acme", &member, "MOB").await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let globex_project = a_project(&app, "globex", &owner, "MOB").await;
    let plan = a_page(&app, &member, Some(&mob), "Plan", "").await;
    let handbook = a_page(&app, &member, None, "Handbook", "").await;
    let old = a_page(&app, &member, None, "Old", "").await;
    app.delete(format!("{}/{}", pages_url(), old["page_id"].as_str().expect("an id")))
        .acting_as(&member)
        .await
        .assert_no_content();
    let epic = an_epic(&workspace, &mob, "Launch").await;
    let foreign_epic = an_epic(&globex, &globex_project, "Foreign epic").await;
    let foreign_page: Value = app
        .post("/api/workspaces/globex/pages")
        .json(json!({ "title": "Foreign page" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let ids = [
        id_of(&plan, "page_id"),
        id_of(&handbook, "page_id"),
        id_of(&old, "page_id"),
        epic.id,
        id_of(&foreign_page, "page_id"),
        foreign_epic.id,
        uuid(),
    ];

    let found = read(&app, &member, ids_query(&ids)).await;

    let mut summary: Vec<String> = found
        .as_array()
        .expect("a list")
        .iter()
        .map(|target| {
            ["kind", "title", "home", "state"]
                .map(|field| target[field].as_str().expect("a string"))
                .join(" ")
        })
        .collect();
    summary.sort();
    assert_eq!(
        summary,
        [
            "epic Launch MOB live",
            "page Handbook wiki live",
            "page Old wiki trashed",
            "page Plan MOB live",
        ]
    );

    app.patch(format!("{}/{}", pages_url(), plan["page_id"].as_str().expect("an id")))
        .json(json!({ "title": "Roadmap" }))
        .acting_as(&member)
        .await
        .assert_ok();
    let renamed = read(&app, &member, ids_query(&[id_of(&plan, "page_id")])).await;
    assert_eq!(titles(&renamed), ["Roadmap"]);

    app.delete(format!(
        "{}/{}/forever",
        pages_url(),
        old["page_id"].as_str().expect("an id")
    ))
    .acting_as(&member)
    .await
    .assert_no_content();
    let purged = read(&app, &member, ids_query(&[id_of(&old, "page_id")])).await;
    assert!(purged.as_array().expect("a list").is_empty());
    let none = read(&app, &member, "/api/workspaces/acme/link-targets").await;
    assert!(none.as_array().expect("a list").is_empty());
}

// AC-12
// GIVEN a member asking for link targets
// WHEN they send 200 ids, 201 ids, an id that is not a UUID, and an empty entry
// THEN 200 ids is answered
// AND each of the other three is 422 on ids
#[laravel::test]
async fn link_targets_take_at_most_two_hundred_valid_ids(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let ids: Vec<Uuid> = (0..=LINKS_PER_BODY).map(|_| uuid()).collect();

    read(&app, &member, ids_query(&ids[..LINKS_PER_BODY])).await;

    for bad in [
        ids_query(&ids),
        ids_query(&ids[..1]) + ",nope",
        ids_query(&ids[..1]) + ",",
    ] {
        app.get(bad)
            .header("accept", "application/json")
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["ids"]);
    }
}

// AC-13
// GIVEN page P linked twice from page A, from MOB-1, from a comment on MOB-1 and from a trashed page
// WHEN a member reads P's linked-from
// THEN it lists A and MOB-1 once each, with their homes and keys
// AND a page of "globex" that names P's id adds nothing
#[laravel::test]
async fn a_page_lists_what_links_to_it(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let mob = a_project(&app, "acme", &member, "MOB").await;
    let owner = a_user("other@example.com").await;
    a_workspace(&owner, "globex").await;
    let p = a_page(&app, &member, None, "P", "").await;
    let link = token(&p);
    a_page(&app, &member, Some(&mob), "A", &format!("{link} and again {link}")).await;
    let trashed = a_page(&app, &member, None, "Trashed", &link).await;
    app.delete(format!(
        "{}/{}",
        pages_url(),
        trashed["page_id"].as_str().expect("an id")
    ))
    .acting_as(&member)
    .await
    .assert_no_content();
    let issue = app
        .post(issues_url("acme", &mob))
        .json(json!({ "title": "One", "type": "task", "description": link }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    a_comment(&app, "acme", &mob, &issue, &member, json!({ "body": link })).await;
    app.post("/api/workspaces/globex/pages")
        .json(json!({ "title": "Foreign", "body": link }))
        .acting_as(&owner)
        .await
        .assert_created();

    let from = read(
        &app,
        &member,
        format!("{}/{}/linked-from", pages_url(), p["page_id"].as_str().expect("an id")),
    )
    .await;

    assert_eq!(titles(&from["pages"]), ["A"]);
    assert_eq!(from["pages"][0]["home"], "MOB");
    assert_eq!(titles(&from["issues"]), ["One"]);
    assert_eq!(from["issues"][0]["key"], "MOB-1");
}

// AC-20
// GIVEN a page of "acme" and an issue with a mention, and a member of "globex"
// AND a disabled member of "acme"
// WHEN the stranger and the disabled member call each link endpoint
// THEN every answer is 404
// AND "globex" asking about the page by its own slug is also 404
// AND the stranger's searches and id lookups come back empty
#[laravel::test]
async fn link_endpoints_stay_inside_the_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mob = a_project(&app, "acme", &member, "MOB").await;
    let one = an_issue(&app, "acme", &mob, &member, "One").await;
    let p = a_page(&app, &member, None, "Rollback", "").await;
    an_epic(&workspace, &mob, "Rollback epic").await;
    let page_id = p["page_id"].as_str().expect("an id");
    let owner = a_user("other@example.com").await;
    a_workspace(&owner, "globex").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let urls = [
        format!("{}/{page_id}/linked-from", pages_url()),
        format!("{}/mentioned-in", issue_url("acme", &mob, &one)),
        format!("{}/search?q=rollback", pages_url()),
        "/api/workspaces/acme/link-targets/search?q=rollback".to_string(),
        format!("/api/workspaces/acme/link-targets?ids={page_id}"),
    ];

    for user in [&owner, &disabled] {
        for url in &urls {
            app.get(url).acting_as(user).await.assert_not_found();
        }
    }

    app.get(format!("/api/workspaces/globex/pages/{page_id}/linked-from"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    for url in [
        "/api/workspaces/globex/pages/search?q=rollback".to_string(),
        "/api/workspaces/globex/link-targets/search?q=rollback".to_string(),
        format!("/api/workspaces/globex/link-targets?ids={page_id}"),
    ] {
        let found = read(&app, &owner, url).await;
        assert!(found.as_array().expect("a list").is_empty());
    }
}
