use crate::common::roster;

use crate::common::http;

use app::actions::pages::{NewPage, create_page, trash_page};
use app::actions::projects::ProjectScope;
use app::models::{AgentSession, Epic, Hue, Page, SessionStatus, User, Workspace};
use http::{a_comment, a_project, a_workspace_with_member, an_issue, comments_url, issue_url, issues_url};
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
    trash_page(workspace.id, member.id, page.id)
        .await
        .expect("a trashed page");
    let mut epic = an_epic(&workspace, &pay, "Refund deleted").await;
    let deleted_at = Some(laravel::now().timestamp());
    update!(epic { deleted_at }).await.expect("a deleted epic");

    let found = search(&app, &member, "refund").await;

    for kind in ["issues", "epics", "pages", "sessions"] {
        assert!(titles(&found, kind).is_empty(), "{kind}");
    }
}

async fn a_described_issue(app: &Application, slug: &str, project: &Value, user: &User, description: &str) -> Value {
    let issue = an_issue(app, slug, project, user, "Plain title").await;
    app.patch(issue_url(slug, project, &issue))
        .json(json!({ "description": description }))
        .acting_as(user)
        .await
        .assert_ok();

    issue
}

// GIVEN PAY-1 with "refund" in its description and in a comment, and PAY-2 with "refund" only in a comment
// WHEN a member searches "refund"
// THEN each issue is listed once, the description match before the comment match
// AND PAY-1 has a description snippet, and PAY-2 has a snippet with its comment id
#[laravel::test]
async fn a_word_in_a_description_or_a_comment_finds_the_issue_once(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let described = a_described_issue(
        &app,
        "acme",
        &pay,
        &member,
        "The **refund** [fails](https://example.com/log)",
    )
    .await;
    a_comment(
        &app,
        "acme",
        &pay,
        &described,
        &member,
        json!({ "body": "Refund again" }),
    )
    .await;
    let commented = an_issue(&app, "acme", &pay, &member, "Other title").await;
    let comment = a_comment(
        &app,
        "acme",
        &pay,
        &commented,
        &member,
        json!({ "body": "Ask about the refund" }),
    )
    .await;

    let found = search(&app, &member, "refund").await;

    let issues = found["issues"].as_array().expect("issues");
    assert_eq!(issues.len(), 2);
    assert_eq!(issues[0]["key"], "PAY-1");
    assert!(issues[0]["text_match"]["comment_id"].is_null());
    assert_eq!(issues[0]["text_match"]["snippet"], "The refund fails");
    assert_eq!(issues[1]["key"], "PAY-2");
    assert_eq!(issues[1]["text_match"]["comment_id"], comment["comment_id"]);
    assert_eq!(issues[1]["text_match"]["snippet"], "Ask about the refund");
}

// GIVEN a trashed comment, a trashed issue and another workspace's issue that all contain "refund"
// WHEN an acme member searches "refund"
// THEN no issue is listed
#[laravel::test]
async fn text_that_is_trashed_or_foreign_is_not_searched(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let commented = an_issue(&app, "acme", &pay, &member, "Plain title").await;
    let comment = a_comment(
        &app,
        "acme",
        &pay,
        &commented,
        &member,
        json!({ "body": "Refund comment" }),
    )
    .await;
    app.delete(format!(
        "{}/{}",
        comments_url("acme", &pay, &commented),
        comment["comment_id"].as_str().expect("a comment id")
    ))
    .acting_as(&member)
    .await
    .assert_no_content();
    let trashed = a_described_issue(&app, "acme", &pay, &member, "Refund trashed").await;
    app.delete(issue_url("acme", &pay, &trashed))
        .acting_as(&member)
        .await
        .assert_ok();
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let other = a_project(&app, "globex", &outsider, "OTH").await;
    a_described_issue(&app, "globex", &other, &outsider, "Refund foreign").await;

    let found = search(&app, &member, "refund").await;

    assert_eq!(found["issues"], json!([]));
}
