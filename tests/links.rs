#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::links::{LINKS_PER_BODY, LinkSource, write_links};
use app::actions::pages::{NewPage, create_page};
use app::actions::projects::ProjectScope;
use app::models::{Epic, Hue, Page, User, Workspace};
use http::{a_comment, a_project, a_workspace_with_member, an_issue, issues_url};
use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const BACKFILL_SQL: &str = include_str!("../database/backfills/links.sql");

async fn a_page(workspace: &Workspace, author: &User, project_id: Option<Uuid>, title: &str, body: &str) -> Page {
    let input = NewPage {
        parent_id: None,
        project_id,
        title: Some(title.to_string()),
        body: Some(body.to_string()),
        icon: None,
    };

    create_page(workspace.id, author.id, input, false, &ProjectScope::All)
        .await
        .expect("a page")
}

async fn an_epic(workspace: &Workspace, project_id: Uuid, title: &str) -> Epic {
    create!(Epic {
        workspace_id: workspace.id,
        project_id,
        title,
        hue: Hue::Green
    })
    .await
    .expect("an epic")
}

async fn an_issue_saying(
    app: &Application,
    slug: &str,
    project: &Value,
    user: &User,
    title: &str,
    text: &str,
) -> Value {
    app.post(issues_url(slug, project))
        .json(json!({ "title": title, "type": "task", "description": text }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn a_comment_saying(app: &Application, project: &Value, issue: &Value, user: &User, text: &str) {
    a_comment(app, "acme", project, issue, user, json!({ "body": text })).await;
}

fn id_of(value: &Value) -> &str {
    value["issue_id"].as_str().expect("an id")
}

fn project_id_of(project: &Value) -> Uuid {
    project["project_id"].as_str().expect("an id").parse().expect("a uuid")
}

async fn link_rows() -> Vec<String> {
    db::query!(
        "SELECT concat_ws('>', coalesce(source_page_id::text, ''), coalesce(source_issue_id::text, ''), \
                coalesce(source_comment_id::text, ''), coalesce(target_page_id::text, ''), \
                coalesce(target_issue_id::text, '')) \
         FROM links ORDER BY 1"
    )
    .select_as::<String>()
    .await
    .expect("link rows")
}

async fn rerun_backfill() {
    db::query!("DELETE FROM links WHERE source_page_id IS NULL")
        .statement()
        .await
        .expect("links are cleared");
    db::transaction(async |tx| {
        tx.query(BACKFILL_SQL).statement().await?;

        Ok(())
    })
    .await
    .expect("the backfill runs");
}

// Saving a body replaces the links it wrote.
// GIVEN a page whose body links page X and issue MOB-1
// WHEN the body is rewritten to link only page Y
// THEN the page links to Y alone
#[laravel::test]
async fn saving_a_body_replaces_its_links(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    an_issue(&app, "acme", &project, &member, "One").await;
    let x = a_page(&workspace, &member, None, "X", "").await;
    let y = a_page(&workspace, &member, None, "Y", "").await;
    let page = a_page(
        &workspace,
        &member,
        None,
        "Source",
        &format!("[[page:{}]] and MOB-1", x.id),
    )
    .await;
    assert_eq!(link_rows().await.len(), 2);

    write_links(workspace.id, LinkSource::Page(page.id), &format!("[[page:{}]]", y.id))
        .await
        .expect("links");

    assert_eq!(link_rows().await, [format!("{}>>>{}>", page.id, y.id)]);
}

// A link needs a target of the same workspace.
// GIVEN a page of "globex", an unknown id and an epic token
// WHEN a page of "acme" links to them
// THEN no link is stored
#[laravel::test]
async fn links_to_other_workspaces_unknown_ids_and_epics_are_not_stored(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let foreign = a_page(&globex, &owner, None, "Foreign", "").await;
    let globex_project = a_project(&app, "globex", &owner, "MOB").await;
    let foreign_issue = an_issue(&app, "globex", &globex_project, &owner, "Foreign issue").await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let epic = an_epic(&workspace, project_id_of(&project), "Launch").await;
    let body = format!(
        "[[page:{}]] [[issue:{}]] [[page:{}]] [[page:not-an-id]] [[epic:{}]] MOB-9",
        foreign.id,
        id_of(&foreign_issue),
        Uuid::new_v4(),
        epic.id
    );

    a_page(&workspace, &member, None, "Source", &body).await;

    assert!(link_rows().await.is_empty());
}

// A body links at most 200 targets, and the backfill keeps the same ones.
// GIVEN 201 issues and an issue whose description names them all by key
// WHEN the description is saved
// THEN it links to 200 of them
// AND clearing the issue and comment links and running links.sql writes exactly the same rows
#[laravel::test]
async fn a_body_links_at_most_two_hundred_targets_and_the_backfill_agrees(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let mut description = String::new();
    for number in 1..=LINKS_PER_BODY + 1 {
        an_issue(&app, "acme", &project, &member, "Target").await;
        description.push_str(&format!("MOB-{number} "));
    }

    an_issue_saying(&app, "acme", &project, &member, "Hub", &description).await;

    let written = link_rows().await;
    assert_eq!(written.len(), LINKS_PER_BODY);
    rerun_backfill().await;
    assert_eq!(link_rows().await, written);
}

// The backfill writes what write_links writes.
// GIVEN issues and comments that name issues by id token and by key, twice, inside code, and themselves
// AND an issue of another workspace that names the same key and id
// WHEN the issue and comment links are deleted and links.sql runs
// THEN the same six rows come back
// AND the link of a page stays untouched
#[laravel::test]
async fn the_backfill_rebuilds_the_rows_write_links_wrote(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mob = a_project(&app, "acme", &member, "MOB").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let a = an_issue_saying(&app, "acme", &mob, &member, "A", "").await;
    let id = id_of(&a);
    an_issue_saying(
        &app,
        "acme",
        &mob,
        &member,
        "B",
        &format!("see MOB-1 and [[issue:{id}]] again"),
    )
    .await;
    let c = an_issue_saying(
        &app,
        "acme",
        &mob,
        &member,
        "C",
        &format!("```\nMOB-1\n``` and `[[issue:{id}]]` but MOB-2 counts"),
    )
    .await;
    an_issue_saying(&app, "acme", &web, &member, "W", "").await;
    an_issue_saying(&app, "acme", &mob, &member, "D", "itself MOB-4 and WEB-1").await;
    a_comment_saying(&app, &mob, &a, &member, "this one is MOB-2").await;
    a_comment_saying(&app, &mob, &c, &member, &format!("[[issue:{id}]]")).await;
    let owner = a_user("other@example.com").await;
    a_workspace(&owner, "globex").await;
    let globex = a_project(&app, "globex", &owner, "MOB").await;
    an_issue_saying(&app, "globex", &globex, &owner, "G1", "").await;
    an_issue_saying(
        &app,
        "globex",
        &globex,
        &owner,
        "G2",
        &format!("MOB-1 and [[issue:{id}]]"),
    )
    .await;
    let page = a_page(&workspace, &member, None, "Notes", "MOB-1").await;
    let written = link_rows().await;
    assert_eq!(written.len(), 7);

    rerun_backfill().await;

    assert_eq!(link_rows().await, written);
    assert!(written.iter().any(|row| row.starts_with(&page.id.to_string())));
}

// A typed [[Title]] becomes a page link when the body is saved.
// GIVEN a live page titled "Test Page"
// WHEN a page body is saved with [[test page]]
// THEN the stored body holds [[page:<id>]] and the links index points at that page
#[laravel::test]
async fn a_typed_title_is_saved_as_a_page_link(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let target = a_page(&workspace, &member, None, "Test Page", "").await;

    let page = a_page(
        &workspace,
        &member,
        None,
        "Source",
        "See [[test page]] and [[Test Page]].",
    )
    .await;

    let expected = format!("See [[page:{0}]] and [[page:{0}]].", target.id);
    assert_eq!(page.body, expected);
    assert_eq!(link_rows().await, [format!("{}>>>{}>", page.id, target.id)]);
}

// A page of another workspace is not a target.
// GIVEN a page titled "Foreign" in "globex"
// WHEN a page body of "acme" is saved with [[Foreign]]
// THEN the body is stored unchanged and no link is written
#[laravel::test]
async fn a_page_of_another_workspace_does_not_match_a_typed_title(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    a_page(&globex, &owner, None, "Foreign", "").await;

    let page = a_page(&workspace, &member, None, "Source", "See [[Foreign]].").await;

    assert_eq!(page.body, "See [[Foreign]].");
    assert!(link_rows().await.is_empty());
}
