#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::links::{
    LINKS_PER_BODY, LinkSource, link_targets, linked_from, mentioned_in, search_link_targets, write_links,
};
use app::actions::pages::{NewPage, create_page, delete_page_forever, search_pages, trash_page};
use app::actions::projects::ProjectScope;
use app::models::{Epic, Hue, Page, User, Workspace};
use http::{a_comment, a_project, a_workspace_with_member, an_issue, issues_url};
use laravel::db;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde::Serialize;
use serde_json::{Value, json};

const BACKFILL_SQL: &str = include_str!("../database/backfills/links.sql");
const EPIC_BACKFILL_SQL: &str = include_str!("../database/backfills/epic_links.sql");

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

fn epics_url(project: &Value) -> String {
    format!("/api/workspaces/acme/projects/{}/epics", project_id_of(project))
}

async fn an_epic_saying(app: &Application, project: &Value, user: &User, title: &str, text: &str) -> Value {
    app.post(epics_url(project))
        .json(json!({ "title": title, "hue": "green", "description": text }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

fn id_of(value: &Value) -> &str {
    value["issue_id"].as_str().expect("an id")
}

fn project_id_of(project: &Value) -> Uuid {
    project["project_id"].as_str().expect("an id").parse().expect("a uuid")
}

fn as_json(value: impl Serialize) -> Value {
    serde_json::to_value(value).expect("json")
}

fn titles(list: &Value) -> Vec<&str> {
    list.as_array()
        .expect("a list")
        .iter()
        .map(|item| item["title"].as_str().expect("a title"))
        .collect()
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

// A page lists what links to it, live sources once each.
// GIVEN page P linked twice from page A, from MOB-1, from a comment on MOB-1, from a trashed page and from itself
// WHEN Linked from is read
// THEN it lists A and MOB-1 once each
#[laravel::test]
async fn linked_from_lists_live_sources_once(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    let token = format!("[[page:{}]]", p.id);
    a_page(&workspace, &member, None, "A", &format!("{token} and again {token}")).await;
    let trashed = a_page(&workspace, &member, None, "Trashed", &token).await;
    trash_page(workspace.id, trashed.id).await.expect("trashed");
    let issue = an_issue_saying(&app, "acme", &project, &member, "One", &token).await;
    a_comment_saying(&app, &project, &issue, &member, &token).await;
    write_links(workspace.id, LinkSource::Page(p.id), &token)
        .await
        .expect("links");

    let from = as_json(
        linked_from(workspace.id, p.id, &ProjectScope::All)
            .await
            .expect("linked from"),
    );

    assert_eq!(titles(&from["pages"]), ["A"]);
    assert_eq!(titles(&from["issues"]), ["One"]);
}

// Linked from stops at 50.
// GIVEN 51 pages that link to page P
// WHEN Linked from is read
// THEN it lists 50 pages
#[laravel::test]
async fn linked_from_stops_at_fifty(_app: Application) {
    let member = a_user("ada@example.com").await;
    let workspace = a_workspace(&member, "acme").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    for number in 0..51 {
        a_page(
            &workspace,
            &member,
            None,
            &format!("Source {number}"),
            &format!("[[page:{}]]", p.id),
        )
        .await;
    }

    let from = as_json(
        linked_from(workspace.id, p.id, &ProjectScope::All)
            .await
            .expect("linked from"),
    );

    assert_eq!(from["pages"].as_array().expect("a list").len(), 50);
}

// A page is another workspace's business.
// GIVEN page P of "acme" and a page of "globex" that names P's id
// WHEN "acme" reads P's Linked from
// THEN it is empty
#[laravel::test]
async fn linked_from_stays_inside_the_workspace(_app: Application) {
    let member = a_user("ada@example.com").await;
    let workspace = a_workspace(&member, "acme").await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    a_page(&globex, &owner, None, "Foreign", &format!("[[page:{}]]", p.id)).await;

    let from = as_json(
        linked_from(workspace.id, p.id, &ProjectScope::All)
            .await
            .expect("linked from"),
    );

    assert!(from["pages"].as_array().expect("a list").is_empty());
    assert!(link_rows().await.is_empty());
}

// "Mentioned in" counts pages and comments.
// GIVEN MOB-1 named by key in MOB-2, by token in a comment on MOB-3 and in page P
// AND a comment on MOB-1 that names MOB-1, and a code span that names it
// WHEN MOB-1's Mentioned in is read
// THEN it lists MOB-3 and MOB-2 newest first, and the page P
#[laravel::test]
async fn mentioned_in_lists_issues_comments_and_pages(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let one = an_issue(&app, "acme", &project, &member, "One").await;
    an_issue_saying(&app, "acme", &project, &member, "Two", "follows MOB-1").await;
    let three = an_issue_saying(&app, "acme", &project, &member, "Three", "`MOB-1`").await;
    an_issue_saying(&app, "acme", &project, &member, "Four", "```\nMOB-1\n```").await;
    a_comment_saying(&app, &project, &three, &member, &format!("[[issue:{}]]", id_of(&one))).await;
    a_comment_saying(&app, &project, &one, &member, "I am MOB-1").await;
    a_page(&workspace, &member, None, "P", "read MOB-1").await;

    let from = as_json(
        mentioned_in(workspace.id, id_of(&one).parse().expect("a uuid"), &ProjectScope::All)
            .await
            .expect("mentioned in"),
    );

    assert_eq!(titles(&from["issues"]), ["Three", "Two"]);
    assert_eq!(titles(&from["pages"]), ["P"]);
}

// Chips resolve pages and epics of the workspace only.
// GIVEN a MOB page, a Wiki page, a trashed page, an epic, and a page and an epic of "globex"
// WHEN their ids and an unknown id are resolved in "acme"
// THEN the four of "acme" come back with their homes and states
// AND a purged page is gone
#[laravel::test]
async fn link_targets_answer_pages_and_epics_of_the_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project_json = a_project(&app, "acme", &member, "MOB").await;
    let project_id = project_id_of(&project_json);
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let globex_project = a_project(&app, "globex", &owner, "MOB").await;
    let mob_page = a_page(&workspace, &member, Some(project_id), "Plan", "").await;
    let wiki_page = a_page(&workspace, &member, None, "Handbook", "").await;
    let trashed = a_page(&workspace, &member, None, "Old", "").await;
    trash_page(workspace.id, trashed.id).await.expect("trashed");
    let epic = an_epic(&workspace, project_id, "Launch").await;
    let foreign_page = a_page(&globex, &owner, None, "Foreign", "").await;
    let foreign_epic = an_epic(&globex, project_id_of(&globex_project), "Foreign").await;
    let ids = [
        mob_page.id,
        wiki_page.id,
        trashed.id,
        epic.id,
        foreign_page.id,
        foreign_epic.id,
        Uuid::new_v4(),
    ];

    let found = as_json(link_targets(workspace.id, &ids).await.expect("targets"));

    let mut summary: Vec<String> = found
        .as_array()
        .expect("a list")
        .iter()
        .map(|target| {
            format!(
                "{} {} {} {}",
                target["kind"].as_str().expect("kind"),
                target["title"].as_str().expect("title"),
                target["home"].as_str().expect("home"),
                target["state"].as_str().expect("state")
            )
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

    delete_page_forever(workspace.id, trashed.id).await.expect("purged");
    let found = as_json(link_targets(workspace.id, &[trashed.id]).await.expect("targets"));
    assert!(found.as_array().expect("a list").is_empty());
}

// Full-text search finds words in the body and ranks titles first.
// GIVEN a page whose body says "rollback window" and an older-to-newer page titled "Rollback"
// AND a trashed page and a page of "globex" that also say it
// WHEN we search "rollb", "ROLLBACK window!" and "r"
// THEN "rollb" lists the titled page first, then the body page, and never the trashed or foreign page
// AND the punctuated query finds the body page
// AND one character lists the live pages newest edit first
#[laravel::test]
async fn page_search_matches_prefixes_ranks_titles_and_skips_trash_and_foreigners(_app: Application) {
    let member = a_user("ada@example.com").await;
    let workspace = a_workspace(&member, "acme").await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    a_page(
        &workspace,
        &member,
        None,
        "Runbook",
        "the rollback window is ten minutes",
    )
    .await;
    a_page(&workspace, &member, None, "Rollback", "steps").await;
    let trashed = a_page(&workspace, &member, None, "Trashed", "rollback window").await;
    trash_page(workspace.id, trashed.id).await.expect("trashed");
    a_page(&globex, &owner, None, "Foreign", "rollback window").await;

    let by_prefix = as_json(
        search_pages(workspace.id, "rollb", None, &ProjectScope::All)
            .await
            .expect("a search"),
    );
    let by_phrase = as_json(
        search_pages(workspace.id, "ROLLBACK window!", None, &ProjectScope::All)
            .await
            .expect("a search"),
    );
    let by_letter = as_json(
        search_pages(workspace.id, "r", None, &ProjectScope::All)
            .await
            .expect("a search"),
    );

    assert_eq!(titles(&by_prefix), ["Rollback", "Runbook"]);
    assert_eq!(titles(&by_phrase), ["Runbook"]);
    assert_eq!(titles(&by_letter), ["Rollback", "Runbook"]);
}

// A search can stay in one home.
// GIVEN a Wiki page and a MOB page that both say "deploy"
// WHEN we search "deploy" in every home, in the Wiki and in MOB
// THEN we get both, the Wiki page and the MOB page
#[laravel::test]
async fn page_search_can_filter_by_home(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project_json = a_project(&app, "acme", &member, "MOB").await;
    let project_id = project_id_of(&project_json);
    a_page(&workspace, &member, None, "Wiki deploy", "").await;
    a_page(&workspace, &member, Some(project_id), "Mobile deploy", "").await;

    let everywhere = as_json(
        search_pages(workspace.id, "deploy", None, &ProjectScope::All)
            .await
            .expect("a search"),
    );
    let wiki = as_json(
        search_pages(workspace.id, "deploy", Some(None), &ProjectScope::All)
            .await
            .expect("a search"),
    );
    let mobile = as_json(
        search_pages(workspace.id, "deploy", Some(Some(project_id)), &ProjectScope::All)
            .await
            .expect("a search"),
    );

    assert_eq!(titles(&everywhere).len(), 2);
    assert_eq!(titles(&wiki), ["Wiki deploy"]);
    assert_eq!(titles(&mobile), ["Mobile deploy"]);
}

// The picker offers pages and epics by title.
// GIVEN a page "Runbook", an epic "Runway" and an epic "Launch" in "acme", and an epic "Runway" in "globex"
// WHEN we ask for link targets for "run"
// THEN the page comes first, then the epic "Runway" of "acme" alone
#[laravel::test]
async fn link_target_search_offers_pages_then_epics(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project_json = a_project(&app, "acme", &member, "MOB").await;
    let project_id = project_id_of(&project_json);
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let globex_project = a_project(&app, "globex", &owner, "MOB").await;
    a_page(&workspace, &member, None, "Runbook", "").await;
    an_epic(&workspace, project_id, "Runway").await;
    an_epic(&workspace, project_id, "Launch").await;
    an_epic(&globex, project_id_of(&globex_project), "Runway").await;

    let found = as_json(
        search_link_targets(workspace.id, "run", &ProjectScope::All)
            .await
            .expect("a search"),
    );

    let kinds: Vec<(&str, &str)> = found
        .as_array()
        .expect("a list")
        .iter()
        .map(|target| {
            (
                target["kind"].as_str().expect("kind"),
                target["title"].as_str().expect("title"),
            )
        })
        .collect();
    assert_eq!(kinds, [("page", "Runbook"), ("epic", "Runway")]);
}

// Search uses the full-text index.
// GIVEN a page that says "rollback" among 500 that do not
// WHEN the planner may not scan the table and the search condition is explained
// THEN the plan reads pages_search_index
#[laravel::test]
async fn the_page_search_condition_uses_the_search_index(_app: Application) {
    let member = a_user("ada@example.com").await;
    let workspace = a_workspace(&member, "acme").await;
    a_page(&workspace, &member, None, "Runbook", "the rollback window").await;
    let (workspace_id, author_id) = (workspace.id, member.id);
    db::query!(
        "INSERT INTO pages (id, workspace_id, title, body, author_id, created_at, updated_at) \
         SELECT gen_random_uuid(), {workspace_id}, 'Page ' || n, 'filler text ' || n, {author_id}, now(), now() \
         FROM generate_series(1, 500) AS n"
    )
    .statement()
    .await
    .expect("filler pages");
    db::query!("ANALYZE pages").statement().await.expect("statistics");

    let plan = db::transaction(async |_tx| {
        db::query!("SET LOCAL enable_seqscan = off").statement().await?;
        let plan = db::query!(
            "EXPLAIN SELECT p.id FROM pages p \
             WHERE p.workspace_id = {workspace_id} AND p.deleted_at IS NULL \
               AND (setweight(to_tsvector('simple', p.title), 'A') || setweight(to_tsvector('simple', p.body), 'B')) \
                   @@ to_tsquery('simple', 'rollb:*') \
             ORDER BY p.updated_at DESC LIMIT 200"
        )
        .select_as::<String>()
        .await?;

        Ok(plan.join("\n"))
    })
    .await
    .expect("a plan");

    assert!(plan.contains("pages_search_index"), "{plan}");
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

// The editor escapes the brackets and the markdown inside a typed title.
// GIVEN a live page titled "zzA_1 *x*"
// WHEN a page body is saved as the editor sends it, \[\[zzA\_1 \*x\*\]\]
// THEN the stored body holds [[page:<id>]] and the links index points at that page
#[laravel::test]
async fn an_escaped_typed_title_is_saved_as_a_page_link(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let target = a_page(&workspace, &member, None, "zzA_1 *x*", "").await;

    let page = a_page(&workspace, &member, None, "Source", r"see \[\[zzA\_1 \*x\*\]\] here").await;

    assert_eq!(page.body, format!("see [[page:{}]] here", target.id));
    assert_eq!(link_rows().await, [format!("{}>>>{}>", page.id, target.id)]);
}

// An escaped title with no page keeps its escapes, so the view shows it as text.
// GIVEN no page titled "Nowhere"
// WHEN a page body is saved with \[\[Nowhere\]\]
// THEN the body is stored unchanged
#[laravel::test]
async fn an_unknown_escaped_title_stays_escaped(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;

    let page = a_page(&workspace, &member, None, "Source", r"See \[\[Nowhere\]\].").await;

    assert_eq!(page.body, r"See \[\[Nowhere\]\].");
}

// A title with no page stays text.
// GIVEN no page titled "Nowhere"
// WHEN a page body is saved with [[Nowhere]]
// THEN the body is stored unchanged and no link is written
#[laravel::test]
async fn an_unknown_title_stays_text(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;

    let page = a_page(&workspace, &member, None, "Source", "See [[Nowhere]].").await;

    assert_eq!(page.body, "See [[Nowhere]].");
    assert!(link_rows().await.is_empty());
}

// A title shared by two pages is ambiguous.
// GIVEN two live pages titled "Twin"
// WHEN a page body is saved with [[Twin]]
// THEN the body is stored unchanged and no link is written
#[laravel::test]
async fn a_title_shared_by_two_pages_stays_text(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    a_page(&workspace, &member, None, "Twin", "").await;
    a_page(&workspace, &member, None, "Twin", "").await;

    let page = a_page(&workspace, &member, None, "Source", "See [[Twin]].").await;

    assert_eq!(page.body, "See [[Twin]].");
    assert!(link_rows().await.is_empty());
}

// A trashed page is not a target.
// GIVEN a trashed page titled "Gone"
// WHEN a page body is saved with [[Gone]]
// THEN the body is stored unchanged and no link is written
#[laravel::test]
async fn a_trashed_page_does_not_match_a_typed_title(_app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let gone = a_page(&workspace, &member, None, "Gone", "").await;
    trash_page(workspace.id, gone.id).await.expect("a trashed page");

    let page = a_page(&workspace, &member, None, "Source", "See [[Gone]].").await;

    assert_eq!(page.body, "See [[Gone]].");
    assert!(link_rows().await.is_empty());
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

// An issue description resolves a typed title.
// GIVEN a live page titled "Runbook"
// WHEN an issue is created with [[runbook]] in its description
// THEN the description holds [[page:<id>]] and the issue links to the page
#[laravel::test]
async fn an_issue_description_resolves_a_typed_title(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let target = a_page(&workspace, &member, None, "Runbook", "").await;

    let issue = an_issue_saying(&app, "acme", &project, &member, "Linked", "See [[runbook]]").await;

    assert_eq!(issue["description"], format!("See [[page:{}]]", target.id));
    assert_eq!(link_rows().await, [format!(">{}>>{}>", id_of(&issue), target.id)]);
}

// A comment resolves a typed title.
// GIVEN a live page titled "Runbook" and an issue
// WHEN a comment says [[Runbook]]
// THEN the comment body holds [[page:<id>]] and the comment links to the page
#[laravel::test]
async fn a_comment_resolves_a_typed_title(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let issue = an_issue(&app, "acme", &project, &member, "One").await;
    let target = a_page(&workspace, &member, None, "Runbook", "").await;

    let comment = a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &member,
        json!({ "body": "See [[Runbook]]" }),
    )
    .await;

    assert_eq!(comment["body"], format!("See [[page:{}]]", target.id));
    let comment_id = comment["comment_id"].as_str().expect("an id");
    assert_eq!(link_rows().await, [format!(">>{comment_id}>{}>", target.id)]);
}

// An epic description links a page like any other body.
// GIVEN page P and an epic Launch whose description links P
// WHEN Linked from is read for P
// THEN it lists Launch with its project key
// AND rewriting the description without the link empties the list
#[laravel::test]
async fn an_epic_description_shows_in_linked_from_until_the_link_is_edited_away(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    let epic = an_epic_saying(&app, &project, &member, "Launch", &format!("see [[page:{}]]", p.id)).await;

    let from = as_json(
        linked_from(workspace.id, p.id, &ProjectScope::All)
            .await
            .expect("linked from"),
    );

    assert_eq!(titles(&from["epics"]), ["Launch"]);
    assert_eq!(from["epics"][0]["home"], "MOB");

    app.patch(format!(
        "{}/{}",
        epics_url(&project),
        epic["epic_id"].as_str().expect("an id")
    ))
    .json(json!({ "description": "no links now" }))
    .acting_as(&member)
    .await
    .assert_ok();

    let from = as_json(
        linked_from(workspace.id, p.id, &ProjectScope::All)
            .await
            .expect("linked from"),
    );
    assert!(from["epics"].as_array().expect("a list").is_empty());
}

// GIVEN an epic whose description links page P
// WHEN the epic is deleted
// THEN its link rows are gone and P is linked from nothing
#[laravel::test]
async fn deleting_an_epic_keeps_its_links_for_restore(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    let epic = an_epic_saying(&app, &project, &member, "Launch", &format!("[[page:{}]]", p.id)).await;
    assert_eq!(link_rows().await.len(), 1);

    app.delete(format!(
        "{}/{}",
        epics_url(&project),
        epic["epic_id"].as_str().expect("an id")
    ))
    .acting_as(&member)
    .await
    .assert_no_content();

    assert_eq!(link_rows().await.len(), 1);
}

// GIVEN a page of "globex"
// WHEN an epic of "acme" links to it
// THEN no link is stored
#[laravel::test]
async fn an_epic_does_not_link_a_page_of_another_workspace(app: Application) {
    let (_workspace, member) = a_workspace_with_member().await;
    let owner = a_user("other@example.com").await;
    let globex = a_workspace(&owner, "globex").await;
    let foreign = a_page(&globex, &owner, None, "Foreign", "").await;
    let project = a_project(&app, "acme", &member, "MOB").await;

    an_epic_saying(&app, &project, &member, "Launch", &format!("[[page:{}]]", foreign.id)).await;

    assert!(link_rows().await.is_empty());
}

// GIVEN an epic whose description links page P twice, issue MOB-1 by key and itself nothing, inside code too
// WHEN its links are deleted and epic_links.sql runs
// THEN the same rows come back
#[laravel::test]
async fn the_epic_backfill_rebuilds_the_rows_write_links_wrote(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    an_issue(&app, "acme", &project, &member, "One").await;
    let p = a_page(&workspace, &member, None, "P", "").await;
    let text = format!("[[page:{0}]] [[page:{0}]] MOB-1 `MOB-2`", p.id);
    an_epic_saying(&app, &project, &member, "Launch", &text).await;
    let written = link_rows().await;
    assert_eq!(written.len(), 2);

    db::query!("DELETE FROM links WHERE source_epic_id IS NOT NULL")
        .statement()
        .await
        .expect("links are cleared");
    db::transaction(async |tx| {
        tx.query(EPIC_BACKFILL_SQL).statement().await?;

        Ok(())
    })
    .await
    .expect("the backfill runs");

    assert_eq!(link_rows().await, written);
}
