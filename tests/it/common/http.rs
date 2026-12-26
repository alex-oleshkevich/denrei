use app::config::mcp::Mcp;
use app::config::webhooks::Webhooks;
use app::models::{File, User, Workspace};
use laravel::db;
use laravel::model::create;
use laravel::storage::{self, FakeDisk};
use laravel::str::{Uuid, uuid};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

use crate::common::roster::{a_user, a_workspace, join};

pub fn issues_url(slug: &str, project: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/issues",
        project["project_id"].as_str().expect("a project id")
    )
}

pub fn statuses_url(slug: &str, project: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/statuses",
        project["project_id"].as_str().expect("a project id")
    )
}

pub fn issue_url(slug: &str, project: &Value, issue: &Value) -> String {
    format!(
        "{}/{}",
        issues_url(slug, project),
        issue["issue_id"].as_str().expect("an issue id")
    )
}

pub async fn a_workspace_with_member() -> (Workspace, User) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;

    (workspace, member)
}

pub async fn a_project(app: &Application, slug: &str, user: &User, key: &str) -> Value {
    app.post(format!("/api/workspaces/{slug}/projects"))
        .json(json!({ "name": "Payments", "key": key, "hue": "blue" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

pub async fn an_issue(app: &Application, slug: &str, project: &Value, user: &User, title: &str) -> Value {
    app.post(issues_url(slug, project))
        .json(json!({ "title": title, "type": "task" }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

pub fn comments_url(slug: &str, project: &Value, issue: &Value) -> String {
    format!("{}/comments", issue_url(slug, project, issue))
}

pub async fn a_comment(
    app: &Application,
    slug: &str,
    project: &Value,
    issue: &Value,
    user: &User,
    body: Value,
) -> Value {
    app.post(comments_url(slug, project, issue))
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

pub fn labels_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/labels")
}

pub fn label_url(slug: &str, label: &Value) -> String {
    format!(
        "{}/{}",
        labels_url(slug),
        label["label_id"].as_str().expect("a label id")
    )
}

pub fn fake_default_disk() -> FakeDisk {
    storage::fake(&laravel::config().filesystems.default).expect("a fake default disk")
}

pub async fn request_upload(app: &Application, user: &User, mime: &str, size: usize) -> Value {
    app.post("/api/workspaces/acme/uploads")
        .json(json!({ "mime": mime, "size": size }))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

pub async fn put_bytes(app: &Application, upload: &Value, size: usize) {
    app.put(upload["upload"]["url"].as_str().expect("an upload url"))
        .body("x".repeat(size))
        .await
        .assert_no_content();
}

pub async fn confirm(app: &Application, user: &User, path: &Value, name: &str, mime: &str) -> TestResponse {
    app.post("/api/workspaces/acme/files")
        .json(json!({ "path": path, "name": name, "mime": mime }))
        .acting_as(user)
        .await
}

pub async fn an_uploaded_file(app: &Application, user: &User, name: &str, mime: &str, size: usize) -> Value {
    let upload = request_upload(app, user, mime, size).await;
    put_bytes(app, &upload, size).await;

    confirm(app, user, &upload["path"], name, mime)
        .await
        .assert_created()
        .json()
}

pub async fn file_with_id(file: &Value) -> File {
    let file_id: Uuid = file["file_id"].as_str().expect("a file id").parse().expect("a uuid");

    File::find(file_id).await.expect("a query").expect("a file row")
}

pub async fn a_file_row(workspace: &Workspace, uploader: &User, name: &str, mime: &str) -> File {
    create!(File {
        workspace_id: workspace.id,
        uploader_id: uploader.id,
        disk: laravel::config().filesystems.default.clone(),
        path: format!("files/{}/{}", workspace.id, uuid()),
        name,
        mime,
        size: 10,
    })
    .await
    .expect("a file row")
}

pub fn app_allowing_private_urls() -> Application {
    app::testing::configure()
        .with_config(|config, _| {
            config.section_mut::<Mcp>().allow_private_urls = true;
            config.section_mut::<Webhooks>().allow_private_urls = true;
        })
        .create()
}

/// The url checks want https, and the fakes speak plain http. Every test starts with a fresh database.
pub async fn allow_http_urls() {
    db::query!("ALTER TABLE mcp_servers DROP CONSTRAINT mcp_servers_url_check")
        .statement()
        .await
        .expect("a dropped check");
    db::query!("ALTER TABLE webhooks DROP CONSTRAINT webhooks_url_check")
        .statement()
        .await
        .expect("a dropped check");
}

pub fn app_in_password_mode() -> Application {
    app::testing::configure().with_env("AUTH_MODE", "password").create()
}

pub async fn an_api_key(app: &Application, user: &User, scope: &str) -> String {
    app.post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": scope }))
        .acting_as(user)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned()
}
