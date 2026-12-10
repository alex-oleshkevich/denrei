#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared committing helpers are used by other test files")]
mod common;

use std::time::Duration;

use app::actions::files::{delete_orphan_reference, sweep_files};
use app::actions::pages::{
    NewPage, PageChange, PageWrite, create_page, delete_page_forever, discard_blank_pages, discard_page,
    duplicate_page, favorite_pages, find_page, page_detail, page_summaries, place_page_after, purge_trashed_pages,
    restore_page, search_pages, set_favorite, trash_page, update_page,
};
use app::actions::projects::ProjectScope;
use app::models::{Epic, File, Hue, Page, Project, Reference, ReferenceKind, User, Workspace};
use common::{CommittedRow, committing};
use http::{a_file_row, fake_default_disk};
use laravel::db::{self, AnyConnection};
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
const PAGES_PER_LIST: usize = 1000;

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

// AC-3
// GIVEN a page at version 1
// WHEN its title changes, then its body changes with base version 1, then the same body is saved with base version 2
// THEN the version stays 1, becomes 2, and stays 2
#[laravel::test]
async fn only_a_changed_body_bumps_the_version(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;

    let titled = PageChange {
        title: Sometimes::Present("Runbook".to_string()),
        ..no_change()
    };
    assert_eq!(saved(site.update(&page, titled).await).version, 1);
    assert_eq!(saved(site.update(&page, body_change("one", 1)).await).version, 2);
    assert_eq!(saved(site.update(&page, body_change("one", 2)).await).version, 2);

    let detail = site.detail(&page, None).await;
    assert_eq!(detail["title"], "Runbook");
    assert_eq!(detail["body"], "one");
}

// AC-3
// GIVEN a page at version 2
// WHEN it is read with known version 2, with known version 1, and with none
// THEN only the first has no body
#[laravel::test]
async fn a_known_version_gets_no_body(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    saved(site.update(&page, body_change("one", 1)).await);

    assert_eq!(site.detail(&page, Some(2)).await["body"], Value::Null);
    assert_eq!(site.detail(&page, Some(1)).await["body"], "one");
    assert_eq!(site.detail(&page, None).await["body"], "one");
}

// AC-3
// GIVEN a page at version 2 and a tab that still holds version 1
// WHEN that tab saves only a new title and an icon, with no base version
// THEN both are saved and the version stays 2
#[laravel::test]
async fn a_title_or_icon_change_needs_no_version(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    saved(site.update(&page, body_change("one", 1)).await);

    let change = PageChange {
        title: Sometimes::Present("Runbook".to_string()),
        icon: Sometimes::Present(Some("📦".to_string())),
        ..no_change()
    };
    let page = saved(site.update(&page, change).await);

    assert_eq!((page.title.as_str(), page.version), ("Runbook", 2));
}

// AC-3
// GIVEN a page created blank by the app, and a page made by an agent
// WHEN each is changed once
// THEN neither can be discarded any more
#[laravel::test]
async fn a_first_change_clears_discardable(_app: Application) {
    let site = Site::new().await;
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
    let change = PageChange {
        title: Sometimes::Present("Runbook".to_string()),
        ..no_change()
    };

    saved(site.update(&page, change).await);

    assert_eq!(site.detail(&page, None).await["discardable"], false);
}

// AC-4
// GIVEN two tabs on version 1
// WHEN tab A saves "from A" and then tab B saves "from B" with base version 1 and a new title
// THEN B gets a conflict holding version 2 and A's body
// AND the stored body is A's, and B's title was not written
#[laravel::test]
async fn a_stale_body_save_conflicts_and_writes_nothing(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    saved(site.update(&page, body_change("from A", 1)).await);
    let before = last_sync_id(&site.workspace).await;

    let stale = PageChange {
        title: Sometimes::Present("From B".to_string()),
        ..body_change("from B", 1)
    };
    let current = match site.update(&page, stale).await.expect("a write") {
        PageWrite::Conflict(current) => current,
        PageWrite::Saved(_) => panic!("expected a conflict"),
    };

    assert_eq!((current.version, current.body.as_str()), (2, "from A"));
    let detail = site.detail(&page, None).await;
    assert_eq!((&detail["title"], &detail["body"]), (&json!("Notes"), &json!("from A")));
    assert_eq!(last_sync_id(&site.workspace).await, before);
}

// AC-4
// GIVEN a page
// WHEN a body is sent with no base version
// THEN the change is rejected on base_version and nothing is written
#[laravel::test]
async fn a_body_needs_a_base_version(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    let change = PageChange {
        body: Sometimes::Present(Some("one".to_string())),
        ..no_change()
    };

    let error = site.update(&page, change).await.err().expect("a rejection");

    rejected_on(error, "base_version", "Send the version this change is based on.");
    assert_eq!(site.detail(&page, None).await["body"], "");
}

// AC-5
// GIVEN a trashed page
// WHEN it is changed
// THEN the change is rejected with "This page is in the trash."
#[laravel::test]
async fn a_trashed_page_cannot_be_changed(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    let page_id = page.id;
    db::query!("UPDATE pages SET deleted_at = now() WHERE id = {page_id}")
        .statement()
        .await
        .expect("a trashed page");
    let change = PageChange {
        title: Sometimes::Present("Runbook".to_string()),
        ..no_change()
    };

    let error = site.update(&page, change).await.err().expect("a rejection");

    rejected_on(error, "page", "This page is in the trash.");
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

// AC-9
// GIVEN a page
// WHEN it gets the icon 📦, then the icon is cleared
// THEN the list and the detail show 📦, and then no icon
#[laravel::test]
async fn a_page_icon_shows_in_the_detail_and_the_list(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;

    let pick = PageChange {
        icon: Sometimes::Present(Some("📦".to_string())),
        ..no_change()
    };
    saved(site.update(&page, pick).await);

    let listed = page_summaries(site.workspace.id, Some(site.project.id), false)
        .await
        .expect("a list");
    assert_eq!(serde_json::to_value(&listed).expect("json")[0]["icon"], "📦");
    assert_eq!(site.detail(&page, None).await["icon"], "📦");

    let clear = PageChange {
        icon: Sometimes::Present(None),
        ..no_change()
    };
    saved(site.update(&page, clear).await);
    assert_eq!(site.detail(&page, None).await["icon"], Value::Null);
}

// AC-9
// GIVEN a page
// WHEN an icon that is one emoji is set on it, or sent with a new page
// THEN it is accepted: 📦, ⚖️, 1️⃣, #️⃣, flags, tag flags, ZWJ sequences, skin tones and 🍕
// AND an icon that is not one emoji is rejected on icon with "Pick one emoji." and nothing is stored
#[laravel::test]
async fn an_icon_must_be_one_emoji(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    let accepted = ["📦", "⚖️", "1️⃣", "#️⃣", "🇺🇦", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "👨‍👩‍👧‍👦", "🧑🏽‍💻", "👩🏻‍❤️‍💋‍👨🏼", "🍕"];
    let too_long = ["👨"; 9].join("\u{200D}");
    let rejected = [
        "",
        "a",
        "1",
        "ab",
        "🚀🚀",
        "📦a",
        " 📦",
        "📦 ",
        "\u{202E}",
        too_long.as_str(),
    ];

    for icon in accepted {
        let change = PageChange {
            icon: Sometimes::Present(Some(icon.to_string())),
            ..no_change()
        };
        saved(site.update(&page, change).await);
        assert_eq!(site.detail(&page, None).await["icon"], icon);

        let input = NewPage {
            parent_id: None,
            project_id: None,
            title: None,
            body: None,
            icon: Some(icon.to_string()),
        };
        create_page(site.workspace.id, site.member.id, input, false, &ProjectScope::All)
            .await
            .expect("a page");
    }

    let cleared = PageChange {
        icon: Sometimes::Present(None),
        ..no_change()
    };
    saved(site.update(&page, cleared).await);
    let wiki_pages = page_summaries(site.workspace.id, None, false)
        .await
        .expect("a list")
        .len();

    for icon in rejected {
        let change = PageChange {
            icon: Sometimes::Present(Some(icon.to_string())),
            ..no_change()
        };
        let error = site.update(&page, change).await.err().expect("a rejection");
        rejected_on(error, "icon", "Pick one emoji.");

        let input = NewPage {
            parent_id: None,
            project_id: None,
            title: None,
            body: None,
            icon: Some(icon.to_string()),
        };
        let error = create_page(site.workspace.id, site.member.id, input, false, &ProjectScope::All)
            .await
            .expect_err("a rejection");
        rejected_on(error, "icon", "Pick one emoji.");
    }

    assert_eq!(site.detail(&page, None).await["icon"], Value::Null);
    assert_eq!(
        page_summaries(site.workspace.id, None, false)
            .await
            .expect("a list")
            .len(),
        wiki_pages
    );
}

// AC-6
// GIVEN three MOB pages edited in turn, one Wiki page, and one trashed MOB page
// WHEN the MOB list, the Wiki list and the MOB trash are read
// THEN MOB lists its live pages with the newest edit first, the Wiki only its page, and the trash only the trashed one
#[laravel::test]
async fn lists_hold_one_home_newest_edit_first(_app: Application) {
    let site = Site::new().await;
    let (first, second, third) = (
        site.page("First").await,
        site.page("Second").await,
        site.page("Third").await,
    );
    site.page_in(None, "Wiki page").await;
    let trashed = site.page("Old").await;
    let trashed_id = trashed.id;
    db::query!("UPDATE pages SET deleted_at = now() WHERE id = {trashed_id}")
        .statement()
        .await
        .expect("a trashed page");
    saved(site.update(&first, body_change("edited", 1)).await);

    let titles = async |project_id: Option<Uuid>, trashed: bool| -> Vec<String> {
        let list = page_summaries(site.workspace.id, project_id, trashed)
            .await
            .expect("a list");
        serde_json::to_value(list)
            .expect("json")
            .as_array()
            .expect("a list")
            .iter()
            .map(|page| page["title"].as_str().expect("a title").to_string())
            .collect()
    };

    assert_eq!(titles(Some(site.project.id), false).await, ["First", "Third", "Second"]);
    assert_eq!(titles(None, false).await, ["Wiki page"]);
    assert_eq!(titles(Some(site.project.id), true).await, ["Old"]);
    assert_eq!(titles(None, true).await, Vec::<String>::new());
    assert_ne!((second.id, third.id), (first.id, first.id));
}

// AC-6
// GIVEN a home with 1001 pages
// WHEN its list is read
// THEN 1000 pages come back
#[laravel::test]
async fn a_list_stops_at_a_thousand_pages(_app: Application) {
    let site = Site::new().await;
    let (workspace_id, project_id, author_id) = (site.workspace.id, site.project.id, site.member.id);
    db::query!(
        "INSERT INTO pages (id, workspace_id, project_id, title, author_id, created_at, updated_at) \
         SELECT gen_random_uuid(), {workspace_id}, {project_id}, 'Page ' || n, {author_id}, now(), now() \
         FROM generate_series(1, 1001) AS n"
    )
    .statement()
    .await
    .expect("many pages");

    let list = page_summaries(workspace_id, Some(project_id), false)
        .await
        .expect("a list");

    assert_eq!(list.len(), PAGES_PER_LIST);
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
// GIVEN a starred MOB page in the trash
// WHEN it is restored
// THEN it is live again, back in the list and the favorites, and clients are told
#[laravel::test]
async fn a_restored_page_returns_to_the_list_and_the_favorites(_app: Application) {
    let site = Site::new().await;
    let page = site.page("Notes").await;
    set_favorite(site.workspace.id, site.member.id, page.id, true)
        .await
        .expect("a star");
    trash_page(site.workspace.id, page.id).await.expect("a trash");
    let before = last_sync_id(&site.workspace).await;

    restore_page(site.workspace.id, page.id).await.expect("a restore");

    assert!(site.trashed_at(&page).await.is_none());
    assert_eq!(site.home_titles(false).await, ["Notes"]);
    assert_eq!(site.favorite_titles().await, ["Notes"]);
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

// AC-20
// GIVEN a page of workspace "acme"
// WHEN workspace "globex" trashes, restores, deletes, discards or stars it
// THEN every attempt is a 404 and the page is untouched
#[laravel::test]
async fn another_workspace_cannot_trash_or_star_a_page(_app: Application) {
    let site = Site::new().await;
    let page = a_blank_page(&site).await;
    let outsider = a_user("bob@example.com").await;
    let other = a_workspace(&outsider, "globex").await;
    let before = last_sync_id(&site.workspace).await;

    let statuses = [
        trash_page(other.id, page.id).await.err(),
        restore_page(other.id, page.id).await.err(),
        delete_page_forever(other.id, page.id).await.err(),
        discard_page(other.id, site.member.id, page.id).await.err(),
        set_favorite(other.id, outsider.id, page.id, true).await.err(),
    ]
    .map(|error| error.expect("a rejection").status());

    assert_eq!(statuses, [404; 5]);
    assert_eq!(page_row_count(&page).await, 1);
    assert_eq!(last_sync_id(&site.workspace).await, before);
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

// AC-10
// GIVEN an image named by two pages, one of which owns it
// WHEN the owner drops it from its body, and then the other page drops it and the owner saves again
// THEN the file is kept while the other page names it, and the other page never takes it over
// AND it is marked deleted once no body names it
#[laravel::test]
async fn a_file_is_marked_deleted_once_no_page_body_names_it(_app: Application) {
    let _disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    let owner = a_page_naming_a_file(&site, "Owner", &file).await;
    let other = site.page("Other").await;
    let other = saved(
        site.update(&other, body_change(&format!("![x](file:{})", file.id), 1))
            .await,
    );

    let owner = saved(site.update(&owner, body_change("no image", 2)).await);
    let kept = reloaded(&file).await;
    assert_eq!(kept.page_id, Some(owner.id));
    assert!(kept.deleted_at.is_none());

    saved(site.update(&other, body_change("no image", 2)).await);
    saved(site.update(&owner, body_change("still no image", 3)).await);

    assert!(reloaded(&file).await.deleted_at.is_some());
}

// AC-10
// GIVEN an image owned by a page and a stale reference to the same file
// WHEN the orphan reference is deleted
// THEN the page's file is not marked deleted
#[laravel::test]
async fn deleting_an_orphan_reference_keeps_a_page_file(_app: Application) {
    let _disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    a_page_naming_a_file(&site, "Notes", &file).await;
    let reference = create!(Reference {
        workspace_id: site.workspace.id,
        file_id: Some(file.id),
        name: "a.png",
        kind: ReferenceKind::Image,
        added_by: site.member.id
    })
    .await
    .expect("a reference");

    delete_orphan_reference(&reference, laravel::now().plus(1.days()).timestamp())
        .await
        .expect("a sweep step");

    assert!(reloaded(&file).await.deleted_at.is_none());
}

// AC-5, AC-10
// GIVEN a page with an image that was trashed 31 days ago
// WHEN the daily job deletes the page, and the sweep runs a day later and again a day after that
// THEN the file is detached from the page, then marked deleted, then removed with its object
#[laravel::test]
async fn a_purged_pages_files_go_with_the_next_two_sweeps(app: Application) {
    let disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    let page = a_page_naming_a_file(&site, "Notes", &file).await;
    let path = file.path.clone();
    laravel::storage::put(&path, "x").await.expect("an object");
    disk.assert_exists(&path).await;
    trashed_days_ago(&page, 31).await;

    purge_trashed_pages().await.expect("a job");
    let detached = reloaded(&file).await;
    assert_eq!((detached.page_id, detached.deleted_at), (None, None));

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    assert!(reloaded(&file).await.deleted_at.is_some());

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    app.assert_database_count("files", 0).await;
    disk.assert_missing(&path).await;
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

// GIVEN pages A and B (a duplicate of A) sharing an image, and B in the trash
// WHEN A drops the image, the sweep runs across the retention window, and B is restored
// THEN the image stays live with its object and B still names it
#[laravel::test]
async fn a_trashed_duplicate_keeps_the_image_after_the_original_drops_it(app: Application) {
    let disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    let original = a_page_naming_a_file(&site, "Notes", &file).await;
    let path = file.path.clone();
    laravel::storage::put(&path, "x").await.expect("an object");
    let copy = duplicate_page(site.workspace.id, site.member.id, original.id, &ProjectScope::All)
        .await
        .expect("a copy");
    trash_page(site.workspace.id, copy.id).await.expect("a trash");

    site.update(&original, body_change("", 2)).await.expect("a save");
    for _ in 0..3 {
        app.travel(25.hours());
        sweep_files().await.expect("a sweep");
    }
    restore_page(site.workspace.id, copy.id).await.expect("a restore");

    assert!(reloaded(&file).await.deleted_at.is_none());
    disk.assert_exists(&path).await;
    assert!(
        site.detail(&copy, None).await["body"]
            .as_str()
            .expect("a body")
            .contains(&file.id.to_string())
    );
}

// GIVEN pages A and B (a duplicate of A) sharing an image, B in the trash, and A without the image
// WHEN B is purged and the sweep runs on two later days
// THEN the image is marked deleted, then removed with its object
#[laravel::test]
async fn the_image_goes_once_the_last_page_naming_it_is_purged(app: Application) {
    let disk = fake_default_disk();
    let site = Site::new().await;
    let file = a_file_row(&site.workspace, &site.member, "a.png", "image/png").await;
    let original = a_page_naming_a_file(&site, "Notes", &file).await;
    let path = file.path.clone();
    laravel::storage::put(&path, "x").await.expect("an object");
    let copy = duplicate_page(site.workspace.id, site.member.id, original.id, &ProjectScope::All)
        .await
        .expect("a copy");
    trash_page(site.workspace.id, copy.id).await.expect("a trash");
    site.update(&original, body_change("", 2)).await.expect("a save");
    trashed_days_ago(&copy, 31).await;

    purge_trashed_pages().await.expect("a job");
    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    assert!(reloaded(&file).await.deleted_at.is_some());

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    app.assert_database_count("files", 0).await;
    disk.assert_missing(&path).await;
}

// AC-10
// GIVEN 10 000 pages of about 20 KB, 3 unclaimed files a day old, and one of them named by a page body
// WHEN the sweep runs
// THEN the named file is kept and the other 2 are marked deleted
// AND the plan and timing of the page-body check are printed for the record
#[laravel::test]
#[ignore = "a measurement of about 30 s: just test --test pages -- --ignored --nocapture"]
async fn the_sweep_checks_page_bodies_for_unclaimed_files_at_scale(app: Application) {
    let _disk = fake_default_disk();
    let site = Site::new().await;
    let (workspace_id, author_id) = (site.workspace.id, site.member.id);
    db::query!("DROP INDEX pages_search_index")
        .statement()
        .await
        .expect("no search index");
    db::query!(
        "INSERT INTO pages (id, workspace_id, title, body, author_id, created_at, updated_at) \
         SELECT gen_random_uuid(), {workspace_id}, 'Page ' || n, b.body, {author_id}, now(), now() \
         FROM generate_series(1, 10000) AS n, \
              LATERAL (SELECT string_agg('word' || ((n * i) % 5000), ' ') AS body \
                       FROM generate_series(1, 2250) AS i) b"
    )
    .statement()
    .await
    .expect("many pages");
    let mut files = Vec::new();
    for index in 0..3 {
        files.push(a_file_row(&site.workspace, &site.member, &format!("{index}.png"), "image/png").await);
    }
    let named = files[0].id;
    db::query!("UPDATE pages SET body = 'see ![x](file:' || {named} || ')' WHERE title = 'Page 5000'")
        .statement()
        .await
        .expect("a naming page");
    app.travel(25.hours());

    let plan = db::query!(
        "EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF) SELECT 1 FROM files WHERE files.id = {named} AND (\
           EXISTS (SELECT 1 FROM issues WHERE issues.workspace_id = files.workspace_id AND issues.deleted_at IS NULL \
                   AND issues.id IS DISTINCT FROM files.issue_id AND issues.description LIKE '%file:' || files.id::text || '%') \
           OR EXISTS (SELECT 1 FROM pages WHERE pages.workspace_id = files.workspace_id AND pages.deleted_at IS NULL \
                   AND pages.id IS DISTINCT FROM files.page_id AND pages.body LIKE '%file:' || files.id::text || '%'))"
    )
    .select_as::<String>()
    .await
    .expect("a plan");
    let started = std::time::Instant::now();
    sweep_files().await.expect("a sweep");
    eprintln!("{}\nsweep of 3 files: {:?}", plan.join("\n"), started.elapsed());

    assert!(reloaded(&files[0]).await.deleted_at.is_none());
    for file in &files[1..] {
        assert!(reloaded(file).await.deleted_at.is_some());
    }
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

// N-AC-2
// GIVEN a page "Handbook" in MOB
// WHEN subpages "On-call" and "SSO" are created under it without naming a home
// THEN both are in MOB under "Handbook", in the order they were made
// AND "Handbook" is not discardable
#[laravel::test]
async fn a_subpage_joins_its_parents_home_after_its_siblings(_app: Application) {
    let site = Site::new().await;
    let handbook = a_blank_page(&site).await;

    let on_call = site.subpage(&handbook, "On-call").await;
    site.subpage(&handbook, "SSO").await;

    assert_eq!(site.order_in_project(Some(&handbook)).await, ["On-call", "SSO"]);
    let detail = site.detail(&on_call, None).await;
    assert_eq!(detail["home"], "MOB");
    assert_eq!(detail["parent_id"], handbook.id.to_string());
    assert_eq!(site.detail(&handbook, None).await["discardable"], false);
}

// N-AC-2
// GIVEN a blank new page that is a day old
// WHEN a subpage is created under it, and the hourly job runs
// THEN the page and its subpage both survive
#[laravel::test]
async fn a_page_with_a_new_subpage_is_never_discarded_as_blank(_app: Application) {
    let site = Site::new().await;
    let parent = a_blank_page(&site).await;
    let child = site.subpage(&parent, "Notes").await;
    a_page_with_age(&parent, "1 day").await;

    discard_blank_pages().await.expect("a job");
    discard_page(site.workspace.id, site.member.id, parent.id)
        .await
        .expect("a discard");

    assert_eq!(page_row_count(&parent).await, 1);
    assert_eq!(page_row_count(&child).await, 1);
}

// N-AC-2
// GIVEN a blank new page P that is a day old, and a page Q
// WHEN Q moves under P, and the hourly job runs
// THEN P and Q both survive
#[laravel::test]
async fn a_page_that_gets_a_subpage_by_a_move_is_never_discarded_as_blank(_app: Application) {
    let site = Site::new().await;
    let parent = a_blank_page(&site).await;
    let moved = site.page("Notes").await;
    a_page_with_age(&parent, "1 day").await;

    saved(site.put_under(&moved, Some(&parent)).await);
    discard_blank_pages().await.expect("a job");

    assert_eq!(page_row_count(&parent).await, 1);
    assert_eq!(page_row_count(&moved).await, 1);
    assert_eq!(site.detail(&parent, None).await["discardable"], false);
}

// N-AC-13
// GIVEN "Handbook" with subpages "On-call" and "SSO", and a top-level page "Notes"
// WHEN "Notes" moves under "Handbook" after "On-call" in one change
// THEN the order under "Handbook" is "On-call", "Notes", "SSO"
#[laravel::test]
async fn a_page_moves_under_a_parent_and_after_a_subpage_in_one_change(_app: Application) {
    let site = Site::new().await;
    let handbook = site.page("Handbook").await;
    let on_call = site.subpage(&handbook, "On-call").await;
    site.subpage(&handbook, "SSO").await;
    let notes = site.page("Notes").await;

    let change = PageChange {
        parent_id: Sometimes::Present(Some(handbook.id)),
        after_page_id: Sometimes::Present(Some(on_call.id)),
        ..no_change()
    };
    saved(site.update(&notes, change).await);

    assert_eq!(
        site.order_in_project(Some(&handbook)).await,
        ["On-call", "Notes", "SSO"]
    );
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
// GIVEN a page "Handbook" in MOB, a project OPS, and a Wiki page
// WHEN a subpage is created under "Handbook" in OPS, and the Wiki page is moved under "Handbook"
// THEN each is rejected on parent_id with "A subpage stays in its parent's home."
// AND no page is written or changed
#[laravel::test]
async fn a_subpage_stays_in_its_parents_home(_app: Application) {
    let site = Site::new().await;
    let parent = site.page("Handbook").await;
    let wiki_page = a_wiki_page(&site.workspace, &site.member, "Wiki").await;
    let ops = a_project(&site.workspace, "OPS").await;
    let before = last_sync_id(&site.workspace).await;

    let error = site.subpage_of(parent.id, Some(ops.id)).await.expect_err("a rejection");
    rejected_on(error, "parent_id", "A subpage stays in its parent's home.");
    let error = site
        .put_under(&wiki_page, Some(&parent))
        .await
        .err()
        .expect("a rejection");
    rejected_on(error, "parent_id", "A subpage stays in its parent's home.");

    assert_eq!(site.detail(&wiki_page, None).await["parent_id"], Value::Null);
    assert_eq!(site.order_in_project(Some(&parent)).await, Vec::<String>::new());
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

// N-AC-5
// GIVEN top-level pages X, Y and Z, and a subpage Z1 under Z
// WHEN X is moved under Z, and then to the top level
// THEN X is last under Z, and then last at the top level
#[laravel::test]
async fn a_move_under_a_page_goes_last_among_its_new_siblings(_app: Application) {
    let site = Site::new().await;
    let x = site.page("X").await;
    site.page("Y").await;
    let z = site.page("Z").await;
    site.subpage(&z, "Z1").await;

    saved(site.put_under(&x, Some(&z)).await);
    assert_eq!(site.order_in_project(Some(&z)).await, ["Z1", "X"]);
    assert_eq!(site.order_in_project(None).await, ["Y", "Z"]);

    saved(site.put_under(&x, None).await);
    assert_eq!(site.order_in_project(None).await, ["Y", "Z", "X"]);
    assert_eq!(site.order_in_project(Some(&z)).await, ["Z1"]);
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

// N-AC-4
// GIVEN siblings A and B, a subpage A1, a trashed sibling T, and a page of workspace "globex"
// WHEN B is placed after A1, after T, after itself, after the "globex" page and after an unknown id
// THEN each is rejected on after_page_id with "Pick a page beside this one." and the order is A, B
#[laravel::test]
async fn a_page_goes_only_after_a_live_sibling(_app: Application) {
    let site = Site::new().await;
    let other = a_workspace(&a_user("bob@example.com").await, "globex").await;
    let foreign = a_wiki_page(&other, &a_user("cy@example.com").await, "Foreign").await;
    let a = site.page("A").await;
    let b = site.page("B").await;
    let a1 = site.subpage(&a, "A1").await;
    let trashed = site.page("T").await;
    trashed_now(&trashed).await;
    let before = last_sync_id(&site.workspace).await;

    for after in [&a1, &trashed, &b, &foreign] {
        let error = site.put_after(&b, Some(after)).await.err().expect("a rejection");
        rejected_on(error, "after_page_id", "Pick a page beside this one.");
    }
    let unknown = PageChange {
        after_page_id: Sometimes::Present(Some(Uuid::new_v4())),
        ..no_change()
    };
    let error = site.update(&b, unknown).await.err().expect("a rejection");
    rejected_on(error, "after_page_id", "Pick a page beside this one.");

    assert_eq!(site.order_in_project(None).await, ["A", "B", "T"]);
    assert_eq!(last_sync_id(&site.workspace).await, before);
}

// N-AC-4
// GIVEN siblings A and B, and sixty more pages
// WHEN each of the sixty is dropped right after A, which halves the gap each time
// THEN the siblings still read A, the sixty newest first, and B
// AND once the gap is used up the siblings are renumbered, so no two share a position
#[laravel::test]
async fn a_used_up_gap_renumbers_the_siblings(_app: Application) {
    const DROPS: usize = 60;
    let site = Site::new().await;
    let a = site.page("A").await;
    let b = site.page("B").await;
    let mut dropped = Vec::new();
    for index in 0..DROPS {
        dropped.push(site.page(&format!("P{index:02}")).await);
    }

    for page in &dropped {
        saved(site.put_after(page, Some(&a)).await);
    }

    let mut expected = vec!["A".to_string()];
    expected.extend((0..DROPS).rev().map(|index| format!("P{index:02}")));
    expected.push("B".to_string());
    assert_eq!(site.order_in_project(None).await, expected);
    let positions = Page::query()
        .filter(Page::workspace_id.eq(site.workspace.id))
        .pluck(Page::sort_order)
        .await
        .expect("positions");
    let mut distinct = positions.clone();
    distinct.sort_by(f64::total_cmp);
    distinct.dedup();
    assert_eq!(distinct.len(), positions.len());
    assert_eq!(page_row_count(&b).await, 1);
}

// N-AC-5
// GIVEN a Wiki page W, a MOB page P, and under P a page A with a subpage A1 and a trashed subpage A2
// WHEN A is moved to the Wiki without a parent
// THEN A, A1 and A2 are in the Wiki, A1 and A2 stay under A, and A is last at the top level of the Wiki
// AND clients are told about all three
#[laravel::test]
async fn moving_a_page_home_takes_its_whole_subtree_and_clears_its_parent(_app: Application) {
    let site = Site::new().await;
    a_wiki_page(&site.workspace, &site.member, "W").await;
    let p = site.page("P").await;
    let a = site.subpage(&p, "A").await;
    let a1 = site.subpage(&a, "A1").await;
    let a2 = site.subpage(&a, "A2").await;
    trashed_now(&a2).await;
    let before = last_sync_id(&site.workspace).await;
    let to_wiki = PageChange {
        project_id: Sometimes::Present(None),
        ..no_change()
    };

    saved(site.update(&a, to_wiki).await);

    for page in [&a, &a1, &a2] {
        assert_eq!(site.detail(page, None).await["home"], "wiki");
    }
    assert_eq!(site.detail(&a, None).await["parent_id"], Value::Null);
    assert_eq!(site.detail(&a1, None).await["parent_id"], a.id.to_string());
    assert_eq!(site.detail(&a2, None).await["parent_id"], a.id.to_string());
    assert_eq!(site.order_under(None, None).await, ["W", "A"]);
    assert_eq!(site.order_in_project(Some(&p)).await, Vec::<String>::new());
    assert_eq!(last_sync_id(&site.workspace).await, before + 2);
}

// N-AC-5
// GIVEN a MOB page A with a subpage A1, and a Wiki page W
// WHEN A is moved to the Wiki under W
// THEN A and A1 are in the Wiki, with A under W
// AND moving A to the Wiki under a MOB page is rejected with "A subpage stays in its parent's home."
#[laravel::test]
async fn a_page_moves_home_under_a_page_of_the_new_home(_app: Application) {
    let site = Site::new().await;
    let w = a_wiki_page(&site.workspace, &site.member, "W").await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    let other = site.page("Other").await;
    let mismatched = PageChange {
        project_id: Sometimes::Present(None),
        parent_id: Sometimes::Present(Some(other.id)),
        ..no_change()
    };
    let to_wiki_under_w = PageChange {
        project_id: Sometimes::Present(None),
        parent_id: Sometimes::Present(Some(w.id)),
        ..no_change()
    };

    let error = site.update(&a, mismatched).await.err().expect("a rejection");
    rejected_on(error, "parent_id", "A subpage stays in its parent's home.");
    saved(site.update(&a, to_wiki_under_w).await);

    assert_eq!(site.order_under(Some(&w), None).await, ["A"]);
    assert_eq!(site.detail(&a1, None).await["home"], "wiki");
    assert_eq!(site.detail(&a, None).await["parent_id"], w.id.to_string());
}

// N-AC-1, N-AC-9
// GIVEN pages in workspaces "acme" and "globex"
// WHEN a "globex" member moves a "globex" page under an "acme" page, and places it after an "acme" page
// THEN both are rejected as unknown pages
#[laravel::test]
async fn another_workspace_cannot_parent_or_order_a_page(_app: Application) {
    let site = Site::new().await;
    let acme = site.page("Acme").await;
    let bob = a_user("bob@example.com").await;
    let globex = a_workspace(&bob, "globex").await;
    let own = a_wiki_page(&globex, &bob, "Own").await;

    let under = PageChange {
        parent_id: Sometimes::Present(Some(acme.id)),
        ..no_change()
    };
    let after = PageChange {
        after_page_id: Sometimes::Present(Some(acme.id)),
        ..no_change()
    };

    let error = update_page(globex.id, bob.id, own.id, under, &ProjectScope::All)
        .await
        .err()
        .expect("a rejection");
    rejected_on(error, "parent_id", "Pick a page in this workspace.");
    let error = update_page(globex.id, bob.id, own.id, after, &ProjectScope::All)
        .await
        .err()
        .expect("a rejection");
    rejected_on(error, "after_page_id", "Pick a page beside this one.");
    assert_eq!(site.detail(&acme, None).await["parent_id"], Value::Null);
}

async fn committed_siblings(
    connection: &AnyConnection,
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

async fn wait_for_blocked_drops(connection: &AnyConnection) -> bool {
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

// N-AC-6
// GIVEN a trashed page A with subpages A1 and A2, and a subpage A3 trashed a day earlier
// WHEN A is restored
// THEN A, A1 and A2 are back, and A3 stays in the trash
#[laravel::test]
async fn restoring_a_page_brings_back_the_subpages_trashed_with_it(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    site.subpage(&a, "A1").await;
    site.subpage(&a, "A2").await;
    let a3 = site.subpage(&a, "A3").await;
    trash_page(site.workspace.id, a3.id).await.expect("a trash");
    trashed_days_ago(&a3, 1).await;
    trash_page(site.workspace.id, a.id).await.expect("a trash");

    let restored = restore_page(site.workspace.id, a.id).await.expect("a restore");

    assert!(restored.deleted_at.is_none());
    let mut live = site.home_titles(false).await;
    live.sort();
    assert_eq!(live, ["A", "A1", "A2"]);
    assert_eq!(trashed_titles(&site).await, ["A3"]);
}

// N-AC-6
// GIVEN a page A with subpages A1 and A2, all trashed together
// WHEN A1 is restored
// THEN A and A1 are back, A2 stays in the trash, and the trash shows A2 alone
#[laravel::test]
async fn restoring_a_subpage_restores_its_trashed_ancestors_only(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    site.subpage(&a, "A2").await;
    trash_page(site.workspace.id, a.id).await.expect("a trash");
    let before = last_sync_id(&site.workspace).await;

    restore_page(site.workspace.id, a1.id).await.expect("a restore");

    let mut live = site.home_titles(false).await;
    live.sort();
    assert_eq!(live, ["A", "A1"]);
    assert_eq!(trashed_titles(&site).await, ["A2"]);
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// N-AC-6
// GIVEN a trashed page A with a trashed subpage A1
// WHEN A is deleted forever
// THEN both rows are gone and clients are told once
#[laravel::test]
async fn deleting_a_page_forever_deletes_its_subtree(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    trash_page(site.workspace.id, a.id).await.expect("a trash");
    let before = last_sync_id(&site.workspace).await;

    delete_page_forever(site.workspace.id, a.id).await.expect("a delete");

    assert_eq!((page_row_count(&a).await, page_row_count(&a1).await), (0, 0));
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// N-AC-6
// GIVEN a page A trashed 31 days ago with a subpage A1 trashed 40 days ago, and a page B trashed 29 days ago
// WHEN the daily job runs
// THEN A and A1 are deleted, B stays, and clients are told once
#[laravel::test]
async fn the_daily_job_deletes_a_whole_expired_subtree(_app: Application) {
    let site = Site::new().await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    let b = site.page("B").await;
    trash_page(site.workspace.id, a.id).await.expect("a trash");
    trash_page(site.workspace.id, b.id).await.expect("a trash");
    trashed_days_ago(&a, 31).await;
    trashed_days_ago(&a1, 40).await;
    trashed_days_ago(&b, 29).await;
    let before = last_sync_id(&site.workspace).await;

    purge_trashed_pages().await.expect("a job");

    assert_eq!(
        (
            page_row_count(&a).await,
            page_row_count(&a1).await,
            page_row_count(&b).await
        ),
        (0, 0, 1)
    );
    assert_eq!(last_sync_id(&site.workspace).await, before + 1);
}

// N-AC-6, N-AC-9
// GIVEN a trashed page A with a trashed subpage in workspace "acme"
// WHEN a member of workspace "globex" restores it, deletes it forever, and trashes a live page of "acme"
// THEN each is 404 and the pages are as they were
#[laravel::test]
async fn another_workspace_cannot_restore_delete_or_trash_a_subtree(_app: Application) {
    let site = Site::new().await;
    let other = a_workspace(&a_user("bob@example.com").await, "globex").await;
    let a = site.page("A").await;
    let a1 = site.subpage(&a, "A1").await;
    let live = site.page("Live").await;
    trash_page(site.workspace.id, a.id).await.expect("a trash");

    let restored = restore_page(other.id, a.id).await.expect_err("a rejection");
    let deleted = delete_page_forever(other.id, a.id).await.expect_err("a rejection");
    let trashed = trash_page(other.id, live.id).await.expect_err("a rejection");

    for error in [restored, deleted, trashed] {
        assert_eq!(error.status(), 404);
    }
    assert_eq!(trashed_titles(&site).await, ["A"]);
    assert_eq!(site.home_titles(false).await, ["Live"]);
    assert_eq!(page_row_count(&a1).await, 1);
}
