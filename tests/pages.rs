#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared committing helpers are used by other test files")]
mod common;

use std::time::Duration;

use app::actions::files::sweep_files;
use app::actions::pages::{
    NewPage, PageChange, PageWrite, create_page, delete_page_forever, discard_blank_pages, discard_page,
    duplicate_page, favorite_pages, find_page, page_detail, page_summaries, place_page_after, purge_trashed_pages,
    search_pages, set_favorite, trash_page, update_page,
};
use app::actions::projects::ProjectScope;
use app::models::{Epic, File, Hue, Page, Project, User, Workspace};
use common::{CommittedRow, committing};
use http::{a_file_row, fake_default_disk};
use laravel::db::{self, Connection};
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{InvalidInput, Sometimes};
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::{Value, json};
use tokio::sync::oneshot;

const POLL: Duration = Duration::from_millis(10);
const MAX_POLLS: u32 = 1000;

struct Site {
    workspace: Workspace,
    project: Project,
    member: User,
}

impl Site {
    async fn new() -> Self {
        let member = a_user("ada@example.com").await;
        let workspace = a_workspace(&member, "acme").await;
        let project = a_project(&workspace, "MOB").await;

        Self {
            workspace,
            project,
            member,
        }
    }

    async fn page(&self, title: &str) -> Page {
        self.page_in(Some(self.project.id), title).await
    }

    async fn page_in(&self, project_id: Option<Uuid>, title: &str) -> Page {
        let input = NewPage {
            parent_id: None,
            project_id,
            title: Some(title.to_string()),
            body: None,
            icon: None,
        };

        create_page(self.workspace.id, self.member.id, input, false, &ProjectScope::All)
            .await
            .expect("a page")
    }

    async fn update(&self, page: &Page, change: PageChange) -> laravel::Result<PageWrite> {
        update_page(self.workspace.id, self.member.id, page.id, change, &ProjectScope::All).await
    }

    async fn trashed_at(&self, page: &Page) -> Option<Timestamp> {
        find_page(self.workspace.id, page.id)
            .await
            .expect("a query")
            .expect("the page")
            .deleted_at
    }

    async fn home_titles(&self, trashed: bool) -> Vec<String> {
        titles(
            page_summaries(self.workspace.id, Some(self.project.id), trashed)
                .await
                .expect("a list"),
        )
    }

    async fn favorite_titles(&self) -> Vec<String> {
        titles(favorite_pages(self.workspace.id, self.member.id).await.expect("a list"))
    }

    async fn detail(&self, page: &Page, known_version: Option<i32>) -> Value {
        let page = find_page(self.workspace.id, page.id)
            .await
            .expect("a query")
            .expect("the page");
        let detail = page_detail(self.workspace.id, &page, known_version)
            .await
            .expect("a detail");

        serde_json::to_value(detail).expect("json")
    }
}

async fn a_project(workspace: &Workspace, key: &str) -> Project {
    create!(Project {
        workspace_id: workspace.id,
        key,
        name: "Mobile",
        hue: Hue::Blue
    })
    .await
    .expect("a project")
}

fn no_change() -> PageChange {
    PageChange {
        title: Sometimes::Missing,
        icon: Sometimes::Missing,
        body: Sometimes::Missing,
        base_version: None,
        project_id: Sometimes::Missing,
        parent_id: Sometimes::Missing,
        after_page_id: Sometimes::Missing,
        full_width: Sometimes::Missing,
    }
}

fn body_change(body: &str, base_version: i32) -> PageChange {
    PageChange {
        body: Sometimes::Present(Some(body.to_string())),
        base_version: Some(base_version),
        ..no_change()
    }
}

fn saved(write: laravel::Result<PageWrite>) -> Page {
    match write.expect("a write") {
        PageWrite::Saved(page) => page,
        PageWrite::Conflict(_) => panic!("expected the page to be saved"),
    }
}

fn rejected_on(error: laravel::Error, field: &str, message: &str) {
    let invalid = format!("{:?}", error.downcast_ref::<InvalidInput>().expect("an invalid input"));

    assert!(invalid.contains(field) && invalid.contains(message), "{invalid}");
}

// AC-1
// GIVEN no title and no body
// WHEN a page is created in the Wiki
// THEN it is "Untitled", empty, version 1, by the caller, and not discardable unless asked
// AND the workspace sync id moves by one
#[laravel::test]
async fn a_new_page_is_untitled_and_empty(_app: Application) {
    let site = Site::new().await;
    let before = last_sync_id(&site.workspace).await;
    let blank = NewPage {
        parent_id: None,
        project_id: None,
        title: None,
        body: None,
        icon: None,
    };

    let page = create_page(site.workspace.id, site.member.id, blank, true, &ProjectScope::All)
        .await
        .expect("a page");

    let detail = site.detail(&page, None).await;
    assert_eq!(detail["title"], "Untitled");
    assert_eq!(detail["body"], "");
    assert_eq!(detail["version"], 1);
    assert_eq!(detail["home"], "wiki");
    assert_eq!(detail["author_id"], site.member.id.to_string());
    assert_eq!(detail["discardable"], true);
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// AC-7, AC-16
// GIVEN a MOB page that is starred and attached to an epic
// WHEN it is moved to the Wiki
// THEN its id, favorite and attachment stay, and it reads as a Wiki page
// AND its epic is listed with the home "MOB"
#[laravel::test]
async fn moving_a_page_changes_only_its_home(app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    let epic = create!(Epic {
        workspace_id: site.workspace.id,
        project_id: site.project.id,
        title: "Launch",
        hue: Hue::Green
    })
    .await
    .expect("an epic");
    let (user_id, page_id, epic_id, workspace_id) = (site.member.id, page.id, epic.id, site.workspace.id);
    db::query!(
        "INSERT INTO page_favorites (user_id, page_id, workspace_id, created_at) \
         VALUES ({user_id}, {page_id}, {workspace_id}, now())"
    )
    .statement()
    .await
    .expect("a favorite");
    db::query!(
        "INSERT INTO epic_pages (epic_id, page_id, workspace_id, created_at) \
         VALUES ({epic_id}, {page_id}, {workspace_id}, now())"
    )
    .statement()
    .await
    .expect("an attachment");

    let to_wiki = PageChange {
        project_id: Sometimes::Present(None),
        ..no_change()
    };
    let moved = saved(site.update(&page, to_wiki).await);

    assert_eq!((moved.id, moved.project_id), (page.id, None));
    app.assert_database_count("page_favorites", 1).await;
    app.assert_database_count("epic_pages", 1).await;
    let detail = site.detail(&page, None).await;
    assert_eq!(detail["home"], "wiki");
    assert_eq!(
        detail["epics"],
        json!([{
            "epic_id": epic.id.to_string(),
            "project_id": site.project.id.to_string(),
            "home": "MOB",
            "title": "Launch",
            "hue": "green"
        }])
    );
    assert_eq!(
        page_summaries(site.workspace.id, Some(site.project.id), false)
            .await
            .expect("a list")
            .len(),
        0
    );
    assert_eq!(
        page_summaries(site.workspace.id, None, false)
            .await
            .expect("a list")
            .len(),
        1
    );
}

// AC-7, AC-20
// GIVEN a Wiki page, a project of another workspace, and a project that does not exist
// WHEN the page is moved to each, and a page is created in each
// THEN every attempt is rejected on project_id and the page stays in the Wiki
#[laravel::test]
async fn a_page_goes_only_to_a_project_of_its_workspace(_app: Application) {
    let site = Site::new().await;
    let page = site.page_in(None, "Notes").await;
    let other = a_workspace(&a_user("bob@example.com").await, "globex").await;
    let foreign = a_project(&other, "WEB").await;

    for project_id in [foreign.id, Uuid::new_v4()] {
        let change = PageChange {
            project_id: Sometimes::Present(Some(project_id)),
            ..no_change()
        };
        let error = site.update(&page, change).await.err().expect("a rejection");
        rejected_on(error, "project_id", "This project does not exist.");

        let input = NewPage {
            parent_id: None,
            project_id: Some(project_id),
            title: None,
            body: None,
            icon: None,
        };
        let error = create_page(site.workspace.id, site.member.id, input, false, &ProjectScope::All)
            .await
            .expect_err("a rejection");
        rejected_on(error, "project_id", "This project does not exist.");
    }

    assert_eq!(site.detail(&page, None).await["home"], "wiki");
}

// AC-20
// GIVEN a page of workspace "acme"
// WHEN workspace "globex" finds it, lists its home, or changes it
// THEN it is not found, listed or changed
#[laravel::test]
async fn another_workspace_cannot_reach_a_page(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    let other = a_workspace(&a_user("bob@example.com").await, "globex").await;
    let change = PageChange {
        title: Sometimes::Present("Mine".to_string()),
        ..no_change()
    };

    assert!(find_page(other.id, page.id).await.expect("a query").is_none());
    assert!(
        page_summaries(other.id, Some(site.project.id), false)
            .await
            .expect("a list")
            .is_empty()
    );
    let error = update_page(other.id, site.member.id, page.id, change, &ProjectScope::All)
        .await
        .err()
        .expect("a rejection");
    assert_eq!(error.status(), 404);
    assert_eq!(site.detail(&page, None).await["title"], "Notes");
}

fn titles(list: Vec<impl serde::Serialize>) -> Vec<String> {
    serde_json::to_value(list)
        .expect("json")
        .as_array()
        .expect("a list")
        .iter()
        .map(|page| page["title"].as_str().expect("a title").to_string())
        .collect()
}

async fn a_blank_page(site: &Site) -> Page {
    let input = NewPage {
        parent_id: None,
        project_id: Some(site.project.id),
        title: None,
        body: None,
        icon: None,
    };

    create_page(site.workspace.id, site.member.id, input, true, &ProjectScope::All)
        .await
        .expect("a blank page")
}

async fn a_wiki_page(workspace: &Workspace, author: &User, title: &str) -> Page {
    let input = NewPage {
        parent_id: None,
        project_id: None,
        title: Some(title.to_string()),
        body: None,
        icon: None,
    };

    create_page(workspace.id, author.id, input, false, &ProjectScope::All)
        .await
        .expect("a wiki page")
}

async fn a_page_with_age(page: &Page, interval: &str) {
    let page_id = page.id;
    db::query!("UPDATE pages SET created_at = now() - {interval}::interval WHERE id = {page_id}")
        .statement()
        .await
        .expect("an aged page");
}

async fn trashed_days_ago(page: &Page, days: i32) {
    let page_id = page.id;
    db::query!("UPDATE pages SET deleted_at = now() - make_interval(days => {days}) WHERE id = {page_id}")
        .statement()
        .await
        .expect("a trashed page");
}

async fn page_row_count(page: &Page) -> i64 {
    let page_id = page.id;

    db::query!("SELECT count(*) FROM pages WHERE id = {page_id}")
        .scalar::<i64>()
        .await
        .expect("a count")
        .expect("a row")
}

async fn reloaded(file: &File) -> File {
    File::find(file.id).await.expect("a query").expect("a file row")
}

async fn a_page_naming_a_file(site: &Site, title: &str, file: &File) -> Page {
    let page = site.page(title).await;

    saved(
        site.update(&page, body_change(&format!("![x](file:{})", file.id), 1))
            .await,
    )
}

// AC-2
// GIVEN a blank page that a member just made from the app
// WHEN the same member discards it
// THEN the page is gone and clients are told once
#[laravel::test]
async fn a_member_discards_the_blank_page_they_made(_app: Application) {
    let site = Site::new().await;
    let page = a_blank_page(&site).await;
    let before = last_sync_id(&site.workspace).await;

    discard_page(site.workspace.id, site.member.id, page.id)
        .await
        .expect("a discard");

    assert_eq!(page_row_count(&page).await, 0);
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// AC-2
// GIVEN a blank page of Ada, a page made by MCP that is still "Untitled", a page Ada edited, and a page made with a title
// WHEN Ada discards the first page's twin as Bob, and discards each of the others
// THEN every page stays and nothing is announced
#[laravel::test]
async fn a_discard_leaves_every_page_that_is_not_the_callers_blank_page(_app: Application) {
    let site = Site::new().await;
    let bob = a_user("bob@example.com").await;
    join(&site.workspace, &bob, "member").await;
    let blank = a_blank_page(&site).await;
    let from_mcp = site.page("Untitled").await;
    let edited = a_blank_page(&site).await;
    saved(site.update(&edited, body_change("Notes", 1)).await);
    let titled = create_page(
        site.workspace.id,
        site.member.id,
        NewPage {
            parent_id: None,
            project_id: Some(site.project.id),
            title: Some("Meeting".to_string()),
            body: None,
            icon: None,
        },
        true,
        &ProjectScope::All,
    )
    .await
    .expect("a titled page");
    let before = last_sync_id(&site.workspace).await;

    discard_page(site.workspace.id, bob.id, blank.id)
        .await
        .expect("a discard");
    for page in [&from_mcp, &edited, &titled] {
        discard_page(site.workspace.id, site.member.id, page.id)
            .await
            .expect("a discard");
    }

    for page in [&blank, &from_mcp, &edited, &titled] {
        assert_eq!(page_row_count(page).await, 1);
    }
    assert_eq!(last_sync_id(&site.workspace).await, before);
}

// AC-2
// GIVEN blank discardable pages 61 and 59 minutes old, an old page made by MCP, and an old page that was edited once
// WHEN the hourly job runs
// THEN only the 61-minute blank page is deleted, and clients are told once
#[laravel::test]
async fn the_hourly_job_deletes_only_old_blank_pages(_app: Application) {
    let site = Site::new().await;
    let (stale, fresh, edited) = (
        a_blank_page(&site).await,
        a_blank_page(&site).await,
        a_blank_page(&site).await,
    );
    let from_mcp = site.page("Untitled").await;
    saved(site.update(&edited, body_change("Notes", 1)).await);
    a_page_with_age(&stale, "61 minutes").await;
    a_page_with_age(&fresh, "59 minutes").await;
    a_page_with_age(&edited, "3 hours").await;
    a_page_with_age(&from_mcp, "3 hours").await;
    let before = last_sync_id(&site.workspace).await;

    discard_blank_pages().await.expect("a job");

    assert_eq!(page_row_count(&stale).await, 0);
    for page in [&fresh, &edited, &from_mcp] {
        assert_eq!(page_row_count(page).await, 1);
    }
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// AC-5
// GIVEN a MOB page that is starred
// WHEN it is moved to the trash, and then again
// THEN it leaves the live list and the favorites, and shows in the trash
// AND trashing it again keeps its first trashed time
// AND clients are told once
#[laravel::test]
async fn a_trashed_page_leaves_the_lists_and_the_favorites(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    set_favorite(site.workspace.id, site.member.id, page.id, true)
        .await
        .expect("a star");
    let before = last_sync_id(&site.workspace).await;

    trash_page(site.workspace.id, page.id).await.expect("a trash");
    let first_trashed_at = site.trashed_at(&page).await;
    trash_page(site.workspace.id, page.id).await.expect("a second trash");

    assert!(first_trashed_at.is_some());
    assert_eq!(site.trashed_at(&page).await, first_trashed_at);
    assert_eq!(site.home_titles(false).await, Vec::<String>::new());
    assert_eq!(site.home_titles(true).await, ["Notes"]);
    assert_eq!(site.favorite_titles().await, Vec::<String>::new());
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// AC-5
// GIVEN a live page and a trashed page
// WHEN each is deleted forever
// THEN the live page is rejected with "Move the page to the trash first." and stays
// AND the trashed page is deleted and clients are told
#[laravel::test]
async fn only_a_trashed_page_is_deleted_forever(_app: Application) {
    let site = Site::new().await;
    let (live, trashed) = (site.page("Live").await, site.page("Old").await);
    trash_page(site.workspace.id, trashed.id).await.expect("a trash");
    let before = last_sync_id(&site.workspace).await;

    let error = delete_page_forever(site.workspace.id, live.id)
        .await
        .expect_err("a rejection");
    rejected_on(error, "page", "Move the page to the trash first.");
    assert_eq!(page_row_count(&live).await, 1);
    assert_eq!(last_sync_id(&site.workspace).await, before);

    delete_page_forever(site.workspace.id, trashed.id)
        .await
        .expect("a delete");

    assert_eq!(page_row_count(&trashed).await, 0);
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// AC-5
// GIVEN pages trashed 29 and 31 days ago, a starred page trashed 31 days ago, a live page, and a page of another workspace trashed 31 days ago
// WHEN the daily job runs
// THEN only the pages trashed 31 days ago are deleted, with their favorites
// AND each workspace is told once about its own pages
#[laravel::test]
async fn the_daily_job_deletes_only_pages_trashed_over_thirty_days_ago(app: Application) {
    let site = Site::new().await;
    let (recent, old, starred, live) = (
        site.page("Recent").await,
        site.page("Old").await,
        site.page("Starred").await,
        site.page("Live").await,
    );
    set_favorite(site.workspace.id, site.member.id, starred.id, true)
        .await
        .expect("a star");
    trashed_days_ago(&recent, 29).await;
    trashed_days_ago(&old, 31).await;
    trashed_days_ago(&starred, 31).await;
    let outsider = a_user("bob@example.com").await;
    let other = a_workspace(&outsider, "globex").await;
    let foreign = a_wiki_page(&other, &outsider, "Foreign").await;
    trashed_days_ago(&foreign, 31).await;
    let before = last_sync_id(&site.workspace).await;
    let other_before = last_sync_id(&other).await;

    purge_trashed_pages().await.expect("a job");

    for (page, rows) in [(&recent, 1), (&live, 1), (&old, 0), (&starred, 0), (&foreign, 0)] {
        assert_eq!(page_row_count(page).await, rows);
    }
    app.assert_database_count("page_favorites", 0).await;
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
    assert_eq!(last_sync_id(&other).await, other_before + 1);
}

// AC-8
// GIVEN a member with no favorites and a colleague
// WHEN the member stars two pages, one after the other, and the colleague lists favorites
// THEN the member sees them in the order starred, and the colleague sees none
// AND unstarring one leaves the other, and starring a page twice keeps one row
#[laravel::test]
async fn favorites_are_personal_and_keep_the_order_starred(app: Application) {
    let site = Site::new().await;
    let colleague = a_user("bob@example.com").await;
    join(&site.workspace, &colleague, "member").await;
    let (first, second) = (site.page("First").await, site.page("Second").await);
    let (workspace_id, user_id) = (site.workspace.id, site.member.id);
    assert!(favorite_pages(workspace_id, user_id).await.expect("a list").is_empty());
    let before = last_sync_id(&site.workspace).await;

    set_favorite(workspace_id, user_id, second.id, true)
        .await
        .expect("a star");
    app.travel(1.minutes());
    set_favorite(workspace_id, user_id, first.id, true)
        .await
        .expect("a star");
    set_favorite(workspace_id, user_id, first.id, true)
        .await
        .expect("a second star");

    assert_eq!(
        titles(favorite_pages(workspace_id, user_id).await.expect("a list")),
        ["Second", "First"]
    );
    assert!(
        favorite_pages(workspace_id, colleague.id)
            .await
            .expect("a list")
            .is_empty()
    );
    app.assert_database_count("page_favorites", 2).await;
    assert_eq!(last_sync_id(&site.workspace).await, before + 3);

    set_favorite(workspace_id, user_id, second.id, false)
        .await
        .expect("an unstar");

    assert_eq!(
        titles(favorite_pages(workspace_id, user_id).await.expect("a list")),
        ["First"]
    );
}

// AC-10
// GIVEN a page that names an uploaded image
// WHEN a day passes and the sweep runs
// THEN the file belongs to the page and is kept
#[laravel::test]
async fn a_file_named_by_a_page_is_claimed_and_kept(app: Application) {
    let _disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;

    let page = a_page_naming_a_file(&site, "Notes", &file).await;
    app.travel(25.hours());
    sweep_files().await.expect("a sweep");

    let kept = reloaded(&file).await;
    assert_eq!(kept.page_id, Some(page.id));
    assert!(kept.deleted_at.is_none());
}

// GIVEN a page with an image and its duplicate
// WHEN the original drops the image, is trashed 31 days ago, and is purged, and the sweep runs on two later days
// THEN the image stays live with its object while the copy names it
#[laravel::test]
async fn a_duplicate_keeps_the_image_after_the_original_is_purged(app: Application) {
    let disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    let original = a_page_naming_a_file(&site, "Notes", &file).await;
    let path = file.path.clone();
    laravel::storage::put(&path, "x").await.expect("an object");
    duplicate_page(site.workspace.id, site.member.id, original.id, &ProjectScope::All)
        .await
        .expect("a copy");

    site.update(&original, body_change("", 2)).await.expect("a save");
    trashed_days_ago(&original, 31).await;
    purge_trashed_pages().await.expect("a job");
    for _ in 0..2 {
        app.travel(25.hours());
        sweep_files().await.expect("a sweep");
    }

    let kept = reloaded(&file).await;
    assert!(kept.deleted_at.is_none());
    disk.assert_exists(&path).await;
}

impl Site {
    async fn subpage(&self, parent: &Page, title: &str) -> Page {
        let input = NewPage {
            parent_id: Some(parent.id),
            project_id: None,
            title: Some(title.to_string()),
            body: None,
            icon: None,
        };

        create_page(self.workspace.id, self.member.id, input, false, &ProjectScope::All)
            .await
            .expect("a subpage")
    }

    async fn subpage_of(&self, parent_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Page> {
        let input = NewPage {
            parent_id: Some(parent_id),
            project_id,
            title: None,
            body: None,
            icon: None,
        };

        create_page(self.workspace.id, self.member.id, input, false, &ProjectScope::All).await
    }

    async fn put_under(&self, page: &Page, parent: Option<&Page>) -> laravel::Result<PageWrite> {
        let change = PageChange {
            parent_id: Sometimes::Present(parent.map(|parent| parent.id)),
            ..no_change()
        };

        self.update(page, change).await
    }

    async fn put_after(&self, page: &Page, after: Option<&Page>) -> laravel::Result<PageWrite> {
        let change = PageChange {
            after_page_id: Sometimes::Present(after.map(|after| after.id)),
            ..no_change()
        };

        self.update(page, change).await
    }

    async fn order_under(&self, parent: Option<&Page>, project_id: Option<Uuid>) -> Vec<String> {
        Page::query()
            .filter(
                Page::workspace_id.eq(self.workspace.id)
                    & Page::project_id.eq(project_id)
                    & Page::parent_id.eq(parent.map(|parent| parent.id)),
            )
            .order_by(Page::sort_order.asc())
            .order_by(Page::created_at.asc())
            .order_by(Page::id.asc())
            .pluck(Page::title)
            .await
            .expect("titles")
    }

    async fn order_in_project(&self, parent: Option<&Page>) -> Vec<String> {
        self.order_under(parent, Some(self.project.id)).await
    }
}

async fn trashed_now(page: &Page) {
    let page_id = page.id;
    db::query!("UPDATE pages SET deleted_at = now() WHERE id = {page_id}")
        .statement()
        .await
        .expect("a trashed page");
}

// N-AC-1, N-AC-9
// GIVEN a trashed page, a live page of workspace "globex", and a page "Notes"
// WHEN a page is created or "Notes" is moved under the trashed page, the "globex" page or an unknown id
// THEN each is rejected on parent_id with "Pick a page in this workspace."
// AND no page is written or changed
#[laravel::test]
async fn a_parent_must_be_a_live_page_of_the_workspace(_app: Application) {
    let site = Site::new().await;
    let other = a_workspace(&a_user("bob@example.com").await, "globex").await;
    let foreign = a_wiki_page(&other, &a_user("cy@example.com").await, "Foreign").await;
    let trashed = site.page("Old").await;
    trashed_now(&trashed).await;
    let page = site.page("Notes").await;
    let before = last_sync_id(&site.workspace).await;

    for parent_id in [trashed.id, foreign.id, Uuid::new_v4()] {
        let error = site.subpage_of(parent_id, None).await.expect_err("a rejection");
        rejected_on(error, "parent_id", "Pick a page in this workspace.");
        let change = PageChange {
            parent_id: Sometimes::Present(Some(parent_id)),
            ..no_change()
        };
        let error = site.update(&page, change).await.err().expect("a rejection");
        rejected_on(error, "parent_id", "Pick a page in this workspace.");
    }

    assert_eq!(site.detail(&page, None).await["parent_id"], Value::Null);
    assert_eq!(last_sync_id(&site.workspace).await, before);
}

// N-AC-1
// GIVEN pages A > A1 > A2
// WHEN A is moved under A, A1 or A2, and A1 under A2
// THEN each move is rejected on parent_id with "A page cannot move under itself or its subpages."
// AND the tree stays as it was
#[laravel::test]
async fn a_page_cannot_move_under_itself_or_its_subpages(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    let a2 = site.subpage(&a1, "A2").await;

    for (page, parent) in [(&a, &a), (&a, &a1), (&a, &a2), (&a1, &a2)] {
        let error = site.put_under(page, Some(parent)).await.err().expect("a rejection");
        rejected_on(error, "parent_id", "A page cannot move under itself or its subpages.");
    }

    assert_eq!(site.order_in_project(None).await, ["A"]);
    assert_eq!(site.order_in_project(Some(&a)).await, ["A1"]);
    assert_eq!(site.order_in_project(Some(&a1)).await, ["A2"]);
}

// N-AC-4
// GIVEN siblings A, B, C and D
// WHEN D goes first, C goes after D, and A goes after B
// THEN the order is D, C, B, A
// AND no page changes its version or its updated time, and each move tells clients once
#[laravel::test]
async fn a_page_goes_first_in_the_middle_and_last_without_an_edit(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let b = site.page("B").await;
    let c = site.page("C").await;
    let d = site.page("D").await;
    let before = last_sync_id(&site.workspace).await;

    saved(site.put_after(&d, None).await);
    assert_eq!(site.order_in_project(None).await, ["D", "A", "B", "C"]);
    saved(site.put_after(&c, Some(&d)).await);
    assert_eq!(site.order_in_project(None).await, ["D", "C", "A", "B"]);
    let moved = saved(site.put_after(&a, Some(&b)).await);

    assert_eq!(site.order_in_project(None).await, ["D", "C", "B", "A"]);
    assert_eq!((moved.version, moved.updated_at), (a.version, a.updated_at));
    assert_eq!(last_sync_id(&site.workspace).await, before + 3);
}

async fn committed_siblings(
    connection: &Connection,
    url: &str,
    titles: &[&str],
) -> (Vec<CommittedRow>, Uuid, Vec<Uuid>) {
    let (user_id, workspace_id) = (uuid(), uuid());
    let (email, slug) = (
        format!("{user_id}@localhost"),
        format!("race-{}", &user_id.simple().to_string()[..12]),
    );
    db::query!(
        connection,
        "INSERT INTO users (id, name, email, created_at, updated_at) VALUES ({user_id}, 'Racer', {email}, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted user");
    let user_row = CommittedRow::new(user_id, "users", url);
    db::query!(
        connection,
        "INSERT INTO workspaces (id, name, slug, created_at, updated_at) VALUES ({workspace_id}, 'Race', {slug}, now(), now())"
    )
    .statement()
    .await
    .expect("an inserted workspace");
    let workspace_row = CommittedRow::new(workspace_id, "workspaces", url);
    let mut page_ids = Vec::new();
    for (index, &title) in titles.iter().enumerate() {
        let (page_id, position) = (uuid(), index as f64 + 1.0);
        db::query!(
            connection,
            "INSERT INTO pages (id, workspace_id, title, author_id, sort_order, created_at, updated_at) \
             VALUES ({page_id}, {workspace_id}, {title}, {user_id}, {position}, now(), now())"
        )
        .statement()
        .await
        .expect("an inserted page");
        page_ids.push(page_id);
    }

    (vec![workspace_row, user_row], workspace_id, page_ids)
}

async fn wait_for_blocked_drops(connection: &Connection) -> bool {
    for _ in 0..MAX_POLLS {
        let blocked = db::query!(
            connection,
            "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database() \
             AND query LIKE 'SELECT id FROM workspaces%FOR UPDATE'"
        )
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0);

        if blocked >= 2 {
            return true;
        }

        tokio::time::sleep(POLL).await;
    }

    false
}

// N-AC-4
// GIVEN siblings A, B, C and D, and a transaction that holds the workspace lock
// WHEN two members each drop a page after A, and the lock is released once both are waiting for it
// THEN both drops finish, and the four pages keep four different positions
// AND A comes first and B last
#[laravel::test]
async fn two_drops_into_one_gap_wait_for_each_other(_app: Application) {
    let (connection, url) = committing().await;
    let (_rows, workspace_id, page_ids) = committed_siblings(&connection, &url, &["A", "B", "C", "D"]).await;
    let (held, held_signal) = oneshot::channel();
    let (release, release_signal) = oneshot::channel();

    let holder = connection.transaction(async |tx| {
        db::query!(tx, "SELECT id FROM workspaces WHERE id = {workspace_id} FOR UPDATE")
            .statement()
            .await?;
        held.send(()).expect("the test is waiting");
        release_signal.await.expect("the test releases the lock");

        Ok(())
    });
    let a = page_ids[0];
    let drop_after_a = |page_id: Uuid| {
        connection.transaction(async move |tx| place_page_after(tx, workspace_id, page_id, None, None, Some(a)).await)
    };
    let drops = async {
        held_signal.await.expect("the lock is held");

        tokio::join!(drop_after_a(page_ids[2]), drop_after_a(page_ids[3]))
    };
    let releaser = async {
        let waited = wait_for_blocked_drops(&connection).await;
        release.send(()).expect("the holder is waiting");

        waited
    };

    let (held_result, (first, second), waited) = tokio::join!(holder, drops, releaser);

    assert!(waited, "the two drops never waited on the workspace lock");
    held_result.expect("the lock holder commits");
    first.expect("the first drop");
    second.expect("the second drop");
    let titles = db::query!(
        connection,
        "SELECT title FROM pages WHERE workspace_id = {workspace_id} ORDER BY sort_order"
    )
    .select_as::<String>()
    .await
    .expect("titles");
    let positions = db::query!(
        connection,
        "SELECT count(DISTINCT sort_order) FROM pages WHERE workspace_id = {workspace_id}"
    )
    .scalar::<i64>()
    .await
    .expect("a count");
    assert_eq!(positions, Some(4));
    assert_eq!((titles[0].as_str(), titles[3].as_str()), ("A", "B"));
}

async fn trashed_titles(site: &Site) -> Vec<String> {
    let mut titles = site.home_titles(true).await;
    titles.sort();

    titles
}

// N-AC-6
// GIVEN pages A > A1 > A1a and B, with A1 starred
// WHEN A is moved to the trash, and then again
// THEN A, A1 and A1a leave the list, the search and the favorites, and only A shows in the trash
// AND B stays, and clients are told once
#[laravel::test]
async fn trashing_a_page_takes_its_subtree(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    site.subpage(&a1, "A1a").await;
    site.page("B").await;
    set_favorite(site.workspace.id, site.member.id, a1.id, true)
        .await
        .expect("a star");
    let before = last_sync_id(&site.workspace).await;

    trash_page(site.workspace.id, a.id).await.expect("a trash");
    trash_page(site.workspace.id, a.id).await.expect("a second trash");

    assert_eq!(site.home_titles(false).await, ["B"]);
    assert_eq!(trashed_titles(&site).await, ["A"]);
    assert!(site.favorite_titles().await.is_empty());
    assert!(
        search_pages(site.workspace.id, "A1", None, &ProjectScope::All)
            .await
            .expect("a search")
            .is_empty()
    );
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}
