use crate::common::agents;

use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use agents::an_agent_with_runner;
use app::models::{AgentSession, File, User};
use http::{a_project, an_issue, an_uploaded_file, fake_default_disk, issue_url};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

const THUMBS_UP: &str = "%F0%9F%91%8D";

fn id(value: &Value, field: &str) -> String {
    value[field].as_str().expect("an id").to_owned()
}

fn project_url(slug: &str, project: &Value) -> String {
    format!("/api/workspaces/{slug}/projects/{}", id(project, "project_id"))
}

fn release_url(slug: &str, project: &Value, release: &Value) -> String {
    format!("{}/releases/{}", project_url(slug, project), id(release, "release_id"))
}

fn comments_url(slug: &str, project: &Value, release: &Value) -> String {
    format!("{}/comments", release_url(slug, project, release))
}

async fn a_release(app: &Application, slug: &str, project: &Value, user: &User, version: &str) -> Value {
    let reply: Value = app
        .post(format!("{}/releases", project_url(slug, project)))
        .json(json!({ "version": version }))
        .acting_as(user)
        .await
        .assert_created()
        .json();

    reply["release"].clone()
}

async fn a_release_comment(app: &Application, url: &str, user: &User, body: Value) -> Value {
    app.post(url).json(body).acting_as(user).await.assert_created().json()
}

// AC-1, AC-4
// GIVEN release 1.0 and two members
// WHEN one comments with a file, the other replies and reacts, and then tries to edit the first comment
// THEN the list holds both with the release id, no issue id, the reaction and the file
// AND the edit is refused
#[laravel::test]
async fn members_discuss_a_release(app: Application) {
    let _disk = fake_default_disk();
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let release = a_release(&app, "acme", &project, &owner, "1.0").await;
    let url = comments_url("acme", &project, &release);
    let file = an_uploaded_file(&app, &owner, "a.png", "image/png", 10).await;

    let comment = a_release_comment(
        &app,
        &url,
        &owner,
        json!({ "body": "Ship it", "file_ids": [file["file_id"]] }),
    )
    .await;
    let comment_url = format!("{url}/{}", id(&comment, "comment_id"));
    a_release_comment(
        &app,
        &url,
        &member,
        json!({ "body": "Yes", "parent_id": comment["comment_id"] }),
    )
    .await;
    app.put(format!("{comment_url}/reactions/{THUMBS_UP}"))
        .acting_as(&member)
        .await
        .assert_ok();
    app.patch(&comment_url)
        .json(json!({ "body": "No" }))
        .acting_as(&member)
        .await
        .assert_forbidden();

    let comments: Value = app.get(&url).acting_as(&member).await.assert_ok().json();
    assert_eq!(comments[0]["release_id"], release["release_id"]);
    assert_eq!(comments[0]["issue_id"], Value::Null);
    assert_eq!(comments[0]["body"], "Ship it");
    assert_eq!(comments[0]["reactions"]["👍"], json!([member.id]));
    assert_eq!(comments[0]["files"][0]["file_id"], file["file_id"]);
    assert_eq!(comments[1]["parent_id"], comment["comment_id"]);
}

// AC-2
// GIVEN a comment on an issue and a comment on release 1.0
// WHEN a comment on release 1.1 replies to either
// THEN the reply is 422
#[laravel::test]
async fn a_reply_stays_on_its_release(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &owner, "Pay").await;
    let on_issue = http::a_comment(&app, "acme", &project, &issue, &owner, json!({ "body": "Issue" })).await;
    let first = a_release(&app, "acme", &project, &owner, "1.0").await;
    let second = a_release(&app, "acme", &project, &owner, "1.1").await;
    let on_release = a_release_comment(
        &app,
        &comments_url("acme", &project, &first),
        &owner,
        json!({ "body": "Release" }),
    )
    .await;

    for parent in [on_issue, on_release] {
        app.post(comments_url("acme", &project, &second))
            .json(json!({ "body": "Reply", "parent_id": parent["comment_id"] }))
            .acting_as(&owner)
            .await
            .assert_unprocessable();
    }
}

struct Elsewhere {
    owner: User,
    stranger: User,
    pay: Value,
    other: Value,
    release: Value,
    comment_id: String,
}

async fn a_comment_elsewhere(app: &Application) -> Elsewhere {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let pay = a_project(app, "acme", &owner, "PAY").await;
    let web = a_project(app, "acme", &owner, "WEB").await;
    let other = a_project(app, "other", &stranger, "OTH").await;
    let release = a_release(app, "acme", &web, &owner, "1.0").await;
    let comment = a_release_comment(
        app,
        &comments_url("acme", &web, &release),
        &owner,
        json!({ "body": "Web" }),
    )
    .await;

    Elsewhere {
        comment_id: id(&comment, "comment_id"),
        owner,
        stranger,
        pay,
        other,
        release,
    }
}

async fn a_key(app: &Application, slug: &str, user: &User, project_ids: Value) -> String {
    let connection: Value = app
        .post(format!("/api/workspaces/{slug}/connections"))
        .json(json!({ "name": "CI", "scope": "write", "project_ids": project_ids }))
        .acting_as(user)
        .await
        .assert_created()
        .json();

    id(&connection, "token")
}

// AC-3
// GIVEN a comment on a release of project WEB, and projects PAY and, in another workspace, OTH
// WHEN each comment route is called for that release under PAY or in the other workspace
// THEN every call is 404
#[laravel::test]
async fn a_release_of_elsewhere_is_not_found(app: Application) {
    let site = a_comment_elsewhere(&app).await;

    for (url, user) in [
        (comments_url("acme", &site.pay, &site.release), &site.owner),
        (comments_url("other", &site.other, &site.release), &site.stranger),
    ] {
        let comment_url = format!("{url}/{}", site.comment_id);
        app.get(&url).acting_as(user).await.assert_not_found();
        app.post(&url)
            .json(json!({ "body": "x" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.patch(&comment_url)
            .json(json!({ "body": "x" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.delete(&comment_url).acting_as(user).await.assert_not_found();
        app.post(format!("{comment_url}/restore"))
            .acting_as(user)
            .await
            .assert_not_found();
        app.put(format!("{comment_url}/reactions/{THUMBS_UP}"))
            .acting_as(user)
            .await
            .assert_not_found();
        app.delete(format!("{comment_url}/reactions/{THUMBS_UP}"))
            .acting_as(user)
            .await
            .assert_not_found();
    }
}

// AC-3
// GIVEN a comment on a release of project WEB
// WHEN the MCP comment tools are called with a PAY-only key and with a key of another workspace
// THEN every call is not found
// AND an unlimited key of the workspace creates and lists release comments
#[laravel::test]
async fn mcp_comments_on_a_release_stay_in_its_project(app: Application) {
    let site = a_comment_elsewhere(&app).await;
    let limited = a_key(&app, "acme", &site.owner, json!([site.pay["project_id"]])).await;
    let foreign = a_key(&app, "other", &site.stranger, Value::Null).await;
    let release_id = &site.release["release_id"];
    let comment_id = &site.comment_id;

    for token in [&limited, &foreign] {
        for (name, arguments) in [
            ("comment_create", json!({ "release_id": release_id, "body": "x" })),
            ("comment_list", json!({ "release_id": release_id })),
            ("comment_update", json!({ "comment_id": comment_id, "body": "x" })),
            ("comment_delete", json!({ "comment_id": comment_id })),
            ("comment_restore", json!({ "comment_id": comment_id })),
        ] {
            let result = tool(&app, token, name, arguments).await;
            assert!(failure_text(&result).contains("Not found"), "{name}: {result}");
        }
    }

    let full = a_key(&app, "acme", &site.owner, Value::Null).await;
    tool(
        &app,
        &full,
        "comment_create",
        json!({ "release_id": release_id, "body": "From MCP" }),
    )
    .await;
    let listed = tool(&app, &full, "comment_list", json!({ "release_id": release_id })).await;
    assert_eq!(
        listed["structuredContent"]["comments"][1]["body"], "From MCP",
        "{listed}"
    );
}

// AC-5
// GIVEN a comment on a release that is in the trash
// WHEN it is read, and then created, edited, trashed, restored and reacted to, over HTTP and MCP
// THEN reading over HTTP works and every other call is 404 or not found
// AND restoring the release brings the comment back
#[laravel::test]
async fn a_trashed_release_is_read_only(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let release = a_release(&app, "acme", &project, &owner, "1.0").await;
    let url = comments_url("acme", &project, &release);
    let comment = a_release_comment(&app, &url, &owner, json!({ "body": "Kept" })).await;
    let comment_id = id(&comment, "comment_id");
    let comment_url = format!("{url}/{comment_id}");
    let token = http::an_api_key(&app, &owner, "write").await;
    app.delete(release_url("acme", &project, &release))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let comments: Value = app.get(&url).acting_as(&owner).await.assert_ok().json();
    assert_eq!(comments[0]["body"], "Kept");
    app.post(&url)
        .json(json!({ "body": "x" }))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.patch(&comment_url)
        .json(json!({ "body": "x" }))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.delete(&comment_url).acting_as(&owner).await.assert_not_found();
    app.post(format!("{comment_url}/restore"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.put(format!("{comment_url}/reactions/{THUMBS_UP}"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    for (name, arguments) in [
        ("comment_list", json!({ "release_id": release["release_id"] })),
        ("comment_update", json!({ "comment_id": comment_id, "body": "x" })),
        ("comment_delete", json!({ "comment_id": comment_id })),
    ] {
        let result = tool(&app, &token, name, arguments).await;
        assert!(failure_text(&result).contains("Not found"), "{name}: {result}");
    }

    app.post(format!("{}/restore", release_url("acme", &project, &release)))
        .acting_as(&owner)
        .await
        .assert_ok();
    let comments: Value = app.get(&url).acting_as(&owner).await.assert_ok().json();
    assert_eq!(comments[0]["body"], "Kept");
}

// AC-6, AC-9
// GIVEN an issue delegated to an agent whose runner is offline, and a release
// WHEN a release comment mentions the agent and names the issue, and is then edited
// THEN both calls work, no session starts and the issue gets no backlink
#[laravel::test]
async fn a_release_comment_starts_nothing_and_links_nothing(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let builder = an_agent_with_runner(&workspace, "Builder", "disconnected").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &owner, "Pay").await;
    let agent_id = builder.id;
    let issue_id: Uuid = id(&issue, "issue_id").parse().expect("a uuid");
    db::query!("UPDATE issues SET delegate_id = {agent_id} WHERE id = {issue_id}")
        .statement()
        .await
        .expect("a delegate");
    let release = a_release(&app, "acme", &project, &owner, "1.0").await;
    let url = comments_url("acme", &project, &release);
    let body = format!("[[user:{agent_id}]] see PAY-1");

    let comment = a_release_comment(&app, &url, &owner, json!({ "body": body })).await;
    app.patch(format!("{url}/{}", id(&comment, "comment_id")))
        .json(json!({ "body": format!("{body} again") }))
        .acting_as(&owner)
        .await
        .assert_ok();

    assert_eq!(AgentSession::query().count().await.expect("a count"), 0);
    let mentions: Value = app
        .get(format!("{}/mentioned-in", issue_url("acme", &project, &issue)))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let links = db::query!("SELECT count(*) FROM links")
        .scalar::<i64>()
        .await
        .expect("a query");
    assert_eq!(links, Some(0), "{mentions}");
}

// AC-10
// GIVEN a file on a release comment
// WHEN the project is deleted
// THEN the file is gone
#[laravel::test]
async fn deleting_a_project_removes_the_files_of_release_comments(app: Application) {
    let _disk = fake_default_disk();
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let release = a_release(&app, "acme", &project, &owner, "1.0").await;
    let file = an_uploaded_file(&app, &owner, "a.png", "image/png", 10).await;
    a_release_comment(
        &app,
        &comments_url("acme", &project, &release),
        &owner,
        json!({ "body": "With a file", "file_ids": [file["file_id"]] }),
    )
    .await;

    app.delete(project_url("acme", &project))
        .acting_as(&owner)
        .await
        .assert_no_content();

    let file_id: Uuid = id(&file, "file_id").parse().expect("a uuid");
    assert!(File::find(file_id).await.expect("a query").is_none());
}
