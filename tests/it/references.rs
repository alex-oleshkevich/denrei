use crate::common::roster;

use crate::common::http;

use app::actions::files::sweep_files;
use app::models::{File, User};
use http::{a_file_row, a_project, a_workspace_with_member, an_issue, fake_default_disk};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled, logged};
use serde_json::{Value, json};

const NAME_LIMIT: usize = 255;
const URL_LIMIT: usize = 2048;

fn references_url(slug: &str, issue: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/issues/{}/references",
        issue["project_id"].as_str().expect("a project id"),
        issue["issue_id"].as_str().expect("an issue id")
    )
}

fn reference_url(slug: &str, issue: &Value, reference: &Value) -> String {
    format!(
        "{}/{}",
        references_url(slug, issue),
        reference["reference_id"].as_str().expect("a reference id")
    )
}

async fn refer_to_file(app: &Application, issue: &Value, user: &User, file: &File) -> TestResponse {
    app.post(references_url("acme", issue))
        .json(json!({ "file_id": file.id }))
        .acting_as(user)
        .await
}

async fn refer_to_link(app: &Application, issue: &Value, user: &User, url: &str, name: &str) -> TestResponse {
    app.post(references_url("acme", issue))
        .json(json!({ "url": url, "name": name }))
        .acting_as(user)
        .await
}

async fn references_of(app: &Application, issue: &Value, user: &User) -> Vec<Value> {
    let view: Value = app
        .get(references_url("acme", issue))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    view["references"].as_array().expect("a list").clone()
}

async fn reference_rows() -> i64 {
    db::query!("SELECT count(*) FROM \"references\"")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

async fn target_rows() -> i64 {
    db::query!("SELECT count(*) FROM reference_targets")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

async fn reloaded(file: &File) -> File {
    File::find(file.id).await.expect("a query").expect("a file row")
}

// GIVEN confirmed files of type png, mp4, pdf, html and a zip
// WHEN each is added to an issue as a reference
// THEN the replies are 201 with the kinds image, video, pdf, html and file
// AND each reference carries the file's name and an empty summary
// AND the issue lists all five in the order they were added
#[laravel::test]
async fn a_file_reference_takes_its_kind_from_the_stored_type(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let cases = [
        ("image/png", "image"),
        ("video/mp4", "video"),
        ("application/pdf", "pdf"),
        ("text/html", "html"),
        ("application/octet-stream", "file"),
    ];

    for (mime, kind) in cases {
        let file = a_file_row(&workspace, &member, &format!("a-{kind}"), mime).await;
        let created: Value = refer_to_file(&app, &issue, &member, &file)
            .await
            .assert_created()
            .json();
        assert_eq!(created["kind"], kind);
        assert_eq!(created["name"], format!("a-{kind}"));
        assert_eq!(created["summary"], "");
        assert_eq!(created["file_id"], file.id.to_string());
        assert_eq!(created["url"], Value::Null);
        assert_eq!(created["added_by"], member.id.to_string());
    }

    let listed = references_of(&app, &issue, &member).await;
    let kinds: Vec<&Value> = listed.iter().map(|reference| &reference["kind"]).collect();
    assert_eq!(kinds, ["image", "video", "pdf", "html", "file"]);
}

// GIVEN an issue
// WHEN a link with an https URL and a name is added
// THEN the reply is 201 with kind link, the URL and the name
// AND a link without a name, or with both a file and a URL, or with neither, is 422
#[laravel::test]
async fn a_link_reference_needs_a_name_and_exactly_one_source(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;

    let created: Value = refer_to_link(&app, &issue, &member, "https://example.com/spec", "  Spec  ")
        .await
        .assert_created()
        .json();
    assert_eq!(created["kind"], "link");
    assert_eq!(created["url"], "https://example.com/spec");
    assert_eq!(created["name"], "Spec");
    assert_eq!(created["file_id"], Value::Null);

    app.post(references_url("acme", &issue))
        .json(json!({ "url": "https://example.com/spec" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.post(references_url("acme", &issue))
        .json(json!({ "url": "https://example.com/spec", "file_id": file.id, "name": "x" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    app.post(references_url("acme", &issue))
        .json(json!({ "name": "x" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    refer_to_link(
        &app,
        &issue,
        &member,
        "https://example.com",
        &"n".repeat(NAME_LIMIT + 1),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["name"]);
    assert_eq!(references_of(&app, &issue, &member).await.len(), 1);
}

// GIVEN an issue
// WHEN links with a javascript:, ftp:, data: or schemeless URL, or a 2049-character URL, are added
// THEN each reply is 422 on url and nothing is stored
// AND a 2048-character https URL is accepted
#[laravel::test]
async fn only_http_and_https_urls_up_to_2048_characters_are_accepted(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let prefix = "https://example.com/";
    let too_long = format!("{prefix}{}", "a".repeat(URL_LIMIT + 1 - prefix.len()));
    let longest = format!("{prefix}{}", "a".repeat(URL_LIMIT - prefix.len()));

    for url in [
        "javascript:alert(1)",
        "ftp://example.com/a",
        "data:text/html,hi",
        "example.com/a",
        too_long.as_str(),
    ] {
        refer_to_link(&app, &issue, &member, url, "Bad")
            .await
            .assert_unprocessable()
            .assert_invalid(&["url"]);
    }
    assert_eq!(reference_rows().await, 0);

    refer_to_link(&app, &issue, &member, &longest, "Long")
        .await
        .assert_created();
}

// GIVEN a member of both acme and globex who uploaded a file in globex, and an issue of acme
// WHEN the member adds the globex file to the acme issue, and an unknown file id
// THEN each reply is 422 on file_id and no reference exists
// AND a user outside acme, and a disabled member, get 404 on every verb
#[laravel::test]
async fn another_workspaces_file_is_refused_and_strangers_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let outsider = a_user("globex@example.com").await;
    let globex = a_workspace(&outsider, "globex").await;
    roster::join(&globex, &member, "member").await;
    let foreign = a_file_row(&globex, &member, "a.png", "image/png").await;
    let own = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &own).await.assert_created().json();
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;

    refer_to_file(&app, &issue, &member, &foreign)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    app.post(references_url("acme", &issue))
        .json(json!({ "file_id": Uuid::nil() }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    assert_eq!(reference_rows().await, 1);

    for user in [&outsider, &disabled] {
        app.get(references_url("acme", &issue))
            .acting_as(user)
            .await
            .assert_not_found();
        refer_to_file(&app, &issue, user, &own).await.assert_not_found();
        app.patch(reference_url("acme", &issue, &reference))
            .json(json!({ "summary": "x" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.delete(reference_url("acme", &issue, &reference))
            .acting_as(user)
            .await
            .assert_not_found();
    }

    let other_issue_url = references_url("globex", &issue);
    app.get(other_issue_url).acting_as(&outsider).await.assert_not_found();
}

// GIVEN a reference on an issue of acme
// WHEN a member of acme asks for it through another reference id, or an issue id of another workspace
// THEN the reply is 404 and nothing changed
#[laravel::test]
async fn a_reference_is_only_reachable_through_its_own_issue(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let other = an_issue(&app, "acme", &project, &member, "Other").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();

    app.patch(reference_url("acme", &other, &reference))
        .json(json!({ "summary": "x" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(reference_url("acme", &other, &reference))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(references_url(
        "acme",
        &json!({ "project_id": issue["project_id"], "issue_id": Uuid::nil() }),
    ))
    .acting_as(&member)
    .await
    .assert_not_found();

    assert_eq!(references_of(&app, &issue, &member).await.len(), 1);
    assert!(reloaded(&file).await.deleted_at.is_none());
}

// GIVEN a file used only by a reference and another file used by nothing, both 25 hours old
// WHEN the hourly sweep runs
// THEN the referenced file is not marked deleted and the loose one is
// AND after the reference is removed, one sweep a day later deletes it and marks its file, and the next purges the file
#[laravel::test]
async fn the_sweep_keeps_a_file_that_a_reference_uses(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let used = a_file_row(&workspace, &member, "used.png", "image/png").await;
    let loose = a_file_row(&workspace, &member, "loose.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &used)
        .await
        .assert_created()
        .json();

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");

    assert!(reloaded(&used).await.deleted_at.is_none());
    assert!(reloaded(&loose).await.deleted_at.is_some());

    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&member)
        .await
        .assert_no_content();
    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    assert!(reloaded(&used).await.deleted_at.is_some());

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");

    assert!(File::find(used.id).await.expect("a query").is_none());
}

async fn claim_for_issue(file: &File, issue: &Value) {
    let (file_id, issue_id) = (
        file.id,
        issue["issue_id"]
            .as_str()
            .expect("an id")
            .parse::<Uuid>()
            .expect("a uuid"),
    );
    db::query!("UPDATE files SET issue_id = {issue_id} WHERE id = {file_id}")
        .statement()
        .await
        .expect("a claimed file");
}

// GIVEN member A's unclaimed upload, and a file that an issue body already claims
// WHEN member B adds A's upload, and A adds the claimed file
// THEN both replies are 422 on file_id and no reference exists
// AND the claimed file stays out of reach of its own uploader
#[laravel::test]
async fn only_the_uploader_may_reference_an_unclaimed_file(app: Application) {
    let (workspace, b) = a_workspace_with_member().await;
    let a = a_user("ada@example.com").await;
    roster::join(&workspace, &a, "member").await;
    let project = a_project(&app, "acme", &a, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &a, "Pay").await;
    let other = an_issue(&app, "acme", &project, &a, "Other").await;
    let upload = a_file_row(&workspace, &a, "a.png", "image/png").await;
    let claimed = a_file_row(&workspace, &a, "b.png", "image/png").await;
    claim_for_issue(&claimed, &other).await;

    refer_to_file(&app, &issue, &b, &upload)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    refer_to_file(&app, &issue, &a, &claimed)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
    assert_eq!(reference_rows().await, 0);
}

// GIVEN a file that a reference holds and that an issue body claims afterwards
// WHEN the reference is removed
// THEN the file is not marked deleted
// AND WHEN another member adds the same file to the same issue before that, the existing reference is returned
#[laravel::test]
async fn removing_a_reference_never_deletes_a_claimed_file(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let other_member = a_user("other@example.com").await;
    roster::join(&workspace, &other_member, "member").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    let again: Value = refer_to_file(&app, &issue, &other_member, &file)
        .await
        .assert_created()
        .json();
    assert_eq!(again["reference_id"], reference["reference_id"]);
    assert_eq!(reference_rows().await, 1);
    claim_for_issue(&file, &issue).await;

    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&other_member)
        .await
        .assert_no_content();

    assert!(reloaded(&file).await.deleted_at.is_none());
}

// GIVEN the references tables
// WHEN rows break a rule: both a file and a URL, neither, a bad kind, a target with an issue and a project, a repeated target
// THEN the database refuses every one
#[laravel::test]
async fn the_database_refuses_rows_that_break_the_rules(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let (workspace_id, user_id, file_id) = (workspace.id, member.id, file.id);
    let issue_id: Uuid = issue["issue_id"].as_str().expect("an id").parse().expect("a uuid");
    let project_id: Uuid = project["project_id"].as_str().expect("an id").parse().expect("a uuid");
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    let reference_id: Uuid = reference["reference_id"]
        .as_str()
        .expect("an id")
        .parse()
        .expect("a uuid");

    let both = db::query!(
        "INSERT INTO \"references\" (id, workspace_id, file_id, url, name, kind, added_by, created_at, updated_at) VALUES (gen_random_uuid(), {workspace_id}, {file_id}, 'https://a.b', 'x', 'link', {user_id}, now(), now())"
    )
    .statement()
    .await;
    let neither = db::query!(
        "INSERT INTO \"references\" (id, workspace_id, name, kind, added_by, created_at, updated_at) VALUES (gen_random_uuid(), {workspace_id}, 'x', 'link', {user_id}, now(), now())"
    )
    .statement()
    .await;
    let bad_kind = db::query!(
        "INSERT INTO \"references\" (id, workspace_id, url, name, kind, added_by, created_at, updated_at) VALUES (gen_random_uuid(), {workspace_id}, 'https://a.b', 'x', 'audio', {user_id}, now(), now())"
    )
    .statement()
    .await;
    let both_targets = db::query!(
        "INSERT INTO reference_targets (reference_id, issue_id, project_id, created_at) VALUES ({reference_id}, {issue_id}, {project_id}, now())"
    )
    .statement()
    .await;
    let repeated = db::query!(
        "INSERT INTO reference_targets (reference_id, issue_id, created_at) VALUES ({reference_id}, {issue_id}, now())"
    )
    .statement()
    .await;

    let refused = [
        (both, "references_source_check"),
        (neither, "references_source_check"),
        (bad_kind, "references_kind_check"),
        (both_targets, "reference_targets_target_check"),
        (repeated, "reference_targets_issue_unique"),
    ];
    for (result, constraint) in refused {
        let error = result.expect_err("a refused row");
        assert!(format!("{error:#}").contains(constraint), "{error:#}");
    }
}

async fn a_key_limited_to(app: &Application, user: &User, project: &Value) -> String {
    app.post("/api/workspaces/acme/connections")
        .json(json!({ "name": "PAY only", "scope": "write", "project_ids": [project["project_id"]] }))
        .acting_as(user)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned()
}

// GIVEN a file already referenced by a WEB issue, and a key limited to PAY
// WHEN the key posts that file_id on a PAY issue
// THEN the reply is 422 with the message for a file it cannot use
// AND no target row is added
#[laravel::test]
async fn a_limited_key_cannot_reuse_a_reference_from_another_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let pay_issue = an_issue(&app, "acme", &pay, &member, "Pay").await;
    let web_issue = an_issue(&app, "acme", &web, &member, "Web").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    refer_to_file(&app, &web_issue, &member, &file).await.assert_created();
    let limited = a_key_limited_to(&app, &member, &pay).await;

    app.post(references_url("acme", &pay_issue))
        .json(json!({ "file_id": file.id }))
        .token(&limited)
        .await
        .assert_invalid(&["file_id"])
        .assert_json_path(
            "errors.file_id.0",
            "Choose a file you uploaded and have not used elsewhere.",
        );

    assert_eq!(target_rows().await, 1);
}

// GIVEN an issue
// WHEN a member attaches a link, renames it, saves the same name again and removes it
// THEN the log has one row for each change with the name at that time
#[laravel::test]
async fn attachment_steps_are_logged(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let reference: Value = refer_to_link(&app, &issue, &member, "https://example.com/spec", "Spec")
        .await
        .assert_created()
        .json();
    let url = reference_url("acme", &issue, &reference);

    for _ in 0..2 {
        app.patch(url.clone())
            .json(json!({ "name": "Plan" }))
            .acting_as(&member)
            .await
            .assert_ok();
    }
    app.delete(url).acting_as(&member).await.assert_no_content();

    let rows = logged(&workspace, "attachment.").await;
    let steps: Vec<_> = rows.iter().map(|row| (row.kind.as_str(), &row.data["name"])).collect();
    assert_eq!(
        steps,
        [
            ("attachment.added", &json!("Spec")),
            ("attachment.changed", &json!("Plan")),
            ("attachment.removed", &json!("Plan")),
        ]
    );
}
