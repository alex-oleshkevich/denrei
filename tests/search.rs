#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::pages::{NewPage, create_page, trash_page};
use app::actions::projects::ProjectScope;
use app::models::{AgentSession, Epic, Hue, Page, SessionStatus, User, Workspace};
use http::{a_project, a_workspace_with_member, an_issue, issues_url};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

async fn a_page(workspace: &Workspace, author: &User, title: &str, body: &str) -> Page {
    let input = NewPage {
        parent_id: None,
        project_id: None,
        title: Some(title.to_string()),
        body: Some(body.to_string()),
        icon: None,
    };

    create_page(workspace.id, author.id, input, false, &ProjectScope::All)
        .await
        .expect("a page")
}

async fn an_epic(workspace: &Workspace, project: &Value, title: &str) -> Epic {
    create!(Epic {
        workspace_id: workspace.id,
        project_id: project["project_id"]
            .as_str()
            .expect("a project id")
            .parse::<Uuid>()
            .expect("a uuid"),
        title,
        hue: Hue::Green
    })
    .await
    .expect("an epic")
}

async fn a_session(workspace: &Workspace, user: &User, title: &str, closed: bool) -> AgentSession {
    create!(AgentSession {
        workspace_id: workspace.id,
        agent_id: user.id,
        started_by_id: user.id,
        title,
        status: if closed {
            SessionStatus::Closed
        } else {
            SessionStatus::Idle
        },
        last_activity_at: laravel::now(),
        started_at: laravel::now(),
        closed_at: closed.then(laravel::now),
    })
    .await
    .expect("a session")
}

async fn search(app: &Application, user: &User, query: &str) -> Value {
    app.get(format!("/api/workspaces/acme/search?q={query}"))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

fn titles(results: &Value, kind: &str) -> Vec<String> {
    results[kind]
        .as_array()
        .expect("a list")
        .iter()
        .map(|row| row["title"].as_str().expect("a title").to_owned())
        .collect()
}

// GIVEN an issue, an epic, a wiki page, an idle session and a closed session whose titles share a word
// WHEN a member searches that word
// THEN each kind lists its row, the page lives in the wiki, and both sessions are listed
#[laravel::test]
async fn the_workspace_search_finds_every_kind_by_title(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    an_issue(&app, "acme", &pay, &member, "Refund flow").await;
    an_epic(&workspace, &pay, "Refund epic").await;
    a_page(&workspace, &member, "Refund notes", "").await;
    a_session(&workspace, &member, "Refund chat", false).await;
    a_session(&workspace, &member, "Refund old", true).await;

    let found = search(&app, &member, "refund").await;

    assert_eq!(found["issues"][0]["key"], "PAY-1");
    assert_eq!(found["epics"][0]["home"], "PAY");
    assert_eq!(found["pages"][0]["home"], "wiki");
    let mut sessions = titles(&found, "sessions");
    sessions.sort();
    assert_eq!(sessions, ["Refund chat", "Refund old"]);
    assert!(found["sessions"][0]["project_key"].is_null());
}

// GIVEN issues PAY-1 "Alpha" and PAY-2 "Beta"
// WHEN a member searches pay-2, PAY-2, 2 with the project key pay, and 2 without a project key
// THEN the first three find PAY-2 first
// AND the bare number without a project key does not find it
#[laravel::test]
async fn an_issue_is_found_by_key_or_by_number_in_the_current_project(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    an_issue(&app, "acme", &pay, &member, "Alpha").await;
    an_issue(&app, "acme", &pay, &member, "Beta").await;

    for query in ["pay-2", "PAY-2", "2&project_key=pay"] {
        let found = search(&app, &member, query).await;
        assert_eq!(found["issues"][0]["key"], "PAY-2", "{query}");
    }

    let found = search(&app, &member, "2").await;
    assert!(found["issues"].as_array().expect("a list").is_empty());
}

// GIVEN a second workspace with an issue, an epic, a page and a session titled like acme's search word
// WHEN an acme member searches that word, and a user of only the other workspace asks for acme's search
// THEN no foreign row is listed
// AND the outsider gets 404
#[laravel::test]
async fn another_workspace_never_appears_in_the_search(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let outsider = a_user("outsider@example.com").await;
    let globex = a_workspace(&outsider, "globex").await;
    let other = app
        .post("/api/workspaces/globex/projects")
        .json(json!({ "name": "Other", "key": "OTH", "hue": "blue" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    app.post(issues_url("globex", &other))
        .json(json!({ "title": "Refund foreign", "type": "task" }))
        .acting_as(&outsider)
        .await
        .assert_created();
    an_epic(&globex, &other, "Refund foreign").await;
    a_page(&globex, &outsider, "Refund foreign", "").await;
    a_session(&globex, &outsider, "Refund foreign", false).await;

    let found = search(&app, &member, "refund").await;

    for kind in ["issues", "epics", "pages", "sessions"] {
        assert!(titles(&found, kind).is_empty(), "{kind}");
    }
    app.get("/api/workspaces/acme/search?q=refund")
        .acting_as(&outsider)
        .await
        .assert_not_found();
}

// GIVEN a deleted issue, a trashed page and a deleted epic whose titles contain the search word
// WHEN a member searches that word
// THEN none of the three is listed
#[laravel::test]
async fn trashed_items_are_not_listed(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &pay, &member, "Refund gone").await;
    app.delete(http::issue_url("acme", &pay, &issue))
        .acting_as(&member)
        .await
        .assert_ok();
    let page = a_page(&workspace, &member, "Refund trashed", "").await;
    trash_page(workspace.id, page.id).await.expect("a trashed page");
    let mut epic = an_epic(&workspace, &pay, "Refund deleted").await;
    let deleted_at = Some(laravel::now().timestamp());
    update!(epic { deleted_at }).await.expect("a deleted epic");

    let found = search(&app, &member, "refund").await;

    for kind in ["issues", "epics", "pages", "sessions"] {
        assert!(titles(&found, kind).is_empty(), "{kind}");
    }
}

// GIVEN 7 issues and 7 pages titled Bulk
// WHEN a member searches bulk
// THEN 5 issues and 5 pages are listed
#[laravel::test]
async fn the_search_returns_at_most_five_per_kind(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    for number in 1..=7 {
        an_issue(&app, "acme", &pay, &member, &format!("Bulk {number}")).await;
        a_page(&workspace, &member, &format!("Bulk {number}"), "").await;
    }

    let found = search(&app, &member, "bulk").await;

    assert_eq!(titles(&found, "issues").len(), 5);
    assert_eq!(titles(&found, "pages").len(), 5);
}

// GIVEN the issue "Refund flow" created first and "Fix the refund" created later
// WHEN a member searches refund
// THEN the title that starts with the query comes first
#[laravel::test]
async fn a_title_that_starts_with_the_query_ranks_first(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    an_issue(&app, "acme", &pay, &member, "Refund flow").await;
    an_issue(&app, "acme", &pay, &member, "Fix the refund").await;

    let found = search(&app, &member, "refund").await;

    assert_eq!(titles(&found, "issues"), ["Refund flow", "Fix the refund"]);
}

// GIVEN a page titled Plan whose body says refund
// WHEN a member searches refund
// THEN no page is listed
#[laravel::test]
async fn pages_match_by_title_only(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    a_page(&workspace, &member, "Plan", "refund").await;

    let found = search(&app, &member, "refund").await;

    assert!(titles(&found, "pages").is_empty());
}

// GIVEN the issue "100% done_ok"
// WHEN a member searches %, _ and a 300-character query
// THEN % and _ match only literally
// AND the long query answers 200 with four empty lists
#[laravel::test]
async fn the_search_is_literal_and_capped(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    an_issue(&app, "acme", &pay, &member, "100% done_ok").await;
    an_issue(&app, "acme", &pay, &member, "Plain").await;

    for query in ["%25", "_"] {
        let found = search(&app, &member, query).await;
        assert_eq!(titles(&found, "issues"), ["100% done_ok"], "{query}");
    }

    let found = search(&app, &member, &"a".repeat(300)).await;
    for kind in ["issues", "epics", "pages", "sessions"] {
        assert!(titles(&found, kind).is_empty(), "{kind}");
    }
}

// GIVEN a member
// WHEN the query holds a NUL character
// THEN the search answers 422 with an error on q
#[laravel::test]
async fn a_nul_in_the_query_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;

    let refused: Value = app
        .get("/api/workspaces/acme/search?q=a%00b")
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .json();

    assert_eq!(refused["errors"]["q"][0], "Search text cannot contain a NUL character.");
}

// GIVEN the issue "Abacus"
// WHEN a member searches ab, which has no trigram
// THEN the issue is listed
#[laravel::test]
async fn a_two_character_search_still_matches(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    an_issue(&app, "acme", &pay, &member, "Abacus").await;

    let found = search(&app, &member, "ab").await;

    assert_eq!(found["issues"][0]["title"], "Abacus");
}
