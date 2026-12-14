#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::files::{delete_orphan_reference, sweep_files};
use app::actions::references::REFERENCES_PER_ISSUE;
use app::models::{File, Reference, User};
use http::{a_file_row, a_project, a_workspace_with_member, an_issue, fake_default_disk, issue_url};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled, last_sync_id};
use serde_json::{Value, json};

const NAME_LIMIT: usize = 255;
const SUMMARY_LIMIT: usize = 1000;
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

// GIVEN member A's image reference with a summary
// WHEN member B removes it
// THEN the reply is 204, the issue lists nothing and the file is still live
// AND WHEN B adds the same file_id again, the reply is 201 with the same reference and its summary
#[laravel::test]
async fn anyone_can_undo_a_removed_reference_and_it_keeps_its_summary(app: Application) {
    let (workspace, b) = a_workspace_with_member().await;
    let a = a_user("ada@example.com").await;
    roster::join(&workspace, &a, "member").await;
    let project = a_project(&app, "acme", &a, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &a, "Pay").await;
    let file = a_file_row(&workspace, &a, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &a, &file).await.assert_created().json();
    app.patch(reference_url("acme", &issue, &reference))
        .json(json!({ "summary": "Login screen" }))
        .acting_as(&a)
        .await
        .assert_ok();

    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&b)
        .await
        .assert_no_content();

    assert!(references_of(&app, &issue, &b).await.is_empty());
    assert_eq!(target_rows().await, 0);
    assert!(reloaded(&file).await.deleted_at.is_none());

    let again: Value = refer_to_file(&app, &issue, &b, &file).await.assert_created().json();
    assert_eq!(again["reference_id"], reference["reference_id"]);
    assert_eq!(again["summary"], "Login screen");
    assert_eq!(references_of(&app, &issue, &b).await.len(), 1);
}

// GIVEN a removed file reference that nobody added back
// WHEN the sweep runs 23 hours later, and again 25 hours after the removal
// THEN the first sweep keeps the reference and the second deletes it and marks its file deleted
// AND a member who did not upload the file can no longer add it
#[laravel::test]
async fn the_sweep_deletes_an_orphan_reference_a_day_after_its_removal(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, b) = a_workspace_with_member().await;
    let a = a_user("ada@example.com").await;
    roster::join(&workspace, &a, "member").await;
    let project = a_project(&app, "acme", &a, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &a, "Pay").await;
    let file = a_file_row(&workspace, &a, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &a, &file).await.assert_created().json();
    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&a)
        .await
        .assert_no_content();

    app.travel(23.hours());
    sweep_files().await.expect("a sweep");
    assert_eq!(reference_rows().await, 1);
    assert!(reloaded(&file).await.deleted_at.is_none());

    app.travel(2.hours());
    sweep_files().await.expect("a sweep");
    assert_eq!(reference_rows().await, 0);
    assert!(reloaded(&file).await.deleted_at.is_some());
    refer_to_file(&app, &issue, &b, &file)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);
}

// GIVEN one file added to issues A and B
// WHEN A's reference is removed
// THEN B still lists it and the file stays live
// AND WHEN B's is removed too, the reference stays without targets and the file stays live
#[laravel::test]
async fn a_file_shared_by_two_issues_keeps_its_reference_after_the_last_removal(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &project, &member, "A").await;
    let b = an_issue(&app, "acme", &project, &member, "B").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let on_a: Value = refer_to_file(&app, &a, &member, &file).await.assert_created().json();
    let on_b: Value = refer_to_file(&app, &b, &member, &file).await.assert_created().json();
    assert_eq!(on_a["reference_id"], on_b["reference_id"]);
    assert_eq!(reference_rows().await, 1);

    app.delete(reference_url("acme", &a, &on_a))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert_eq!(references_of(&app, &b, &member).await.len(), 1);
    assert!(references_of(&app, &a, &member).await.is_empty());
    assert!(reloaded(&file).await.deleted_at.is_none());

    app.delete(reference_url("acme", &b, &on_b))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert_eq!(reference_rows().await, 1);
    assert_eq!(target_rows().await, 0);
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

// GIVEN a reference
// WHEN its summary is set to a sentence, then cleared with "" and then with null
// THEN each reply carries the new summary and the name stays
// AND a 1001-character summary is 422 on summary
// AND a rename is trimmed, an empty or 256-character name is 422 on name, and the summary is kept
#[laravel::test]
async fn a_reference_summary_and_name_are_edited_in_place(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    let url = reference_url("acme", &issue, &reference);
    let patch = async |body: Value| app.patch(&url).json(body).acting_as(&member).await;

    let set: Value = patch(json!({ "summary": "Login screen" })).await.assert_ok().json();
    assert_eq!(set["summary"], "Login screen");
    assert_eq!(set["name"], "a.png");
    for cleared in [json!(""), Value::Null] {
        patch(json!({ "summary": "Login screen" })).await.assert_ok();
        let view: Value = patch(json!({ "summary": cleared })).await.assert_ok().json();
        assert_eq!(view["summary"], "");
    }

    patch(json!({ "summary": "s".repeat(SUMMARY_LIMIT + 1) }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["summary"]);
    patch(json!({ "summary": "s".repeat(SUMMARY_LIMIT) })).await.assert_ok();

    let renamed: Value = patch(json!({ "name": "  Login  " })).await.assert_ok().json();
    assert_eq!(renamed["name"], "Login");
    assert_eq!(renamed["summary"], "s".repeat(SUMMARY_LIMIT));
    for name in [json!(""), json!("n".repeat(NAME_LIMIT + 1))] {
        patch(json!({ "name": name }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["name"]);
    }
    let listed = references_of(&app, &issue, &member).await;
    assert_eq!(listed[0]["name"], "Login");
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

// GIVEN a file that a page body claims, and an issue
// WHEN the uploader adds the file to the issue as a reference
// THEN the reply is 422 on file_id and no reference exists
// AND the file still belongs to the page
#[laravel::test]
async fn a_file_a_page_owns_cannot_become_a_reference(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Runbook", "body": format!("![a](file:{})", file.id) }))
        .acting_as(&member)
        .await
        .assert_created();
    assert!(reloaded(&file).await.page_id.is_some());

    refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_id"]);

    assert_eq!(reference_rows().await, 0);
    assert!(reloaded(&file).await.page_id.is_some());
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

// GIVEN a file that a reference of issue A holds
// WHEN issue B's description names the file and is saved again without it
// THEN the file is never claimed by B, stays live, and A still lists the reference
// AND a file wrongly claimed by B stays live when B's save drops it
// AND deleting the file through the files API is 422 while the reference exists
#[laravel::test]
async fn a_referenced_file_survives_body_claims_and_file_deletes(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &project, &member, "A").await;
    let b = an_issue(&app, "acme", &project, &member, "B").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    refer_to_file(&app, &a, &member, &file).await.assert_created();
    let save = async |description: String| {
        app.patch(issue_url("acme", &project, &b))
            .json(json!({ "description": description }))
            .acting_as(&member)
            .await
            .assert_ok();
    };

    save(format!("see ![a](file:{})", file.id)).await;
    assert!(reloaded(&file).await.issue_id.is_none());
    save("nothing".to_owned()).await;
    claim_for_issue(&file, &b).await;
    save("still nothing".to_owned()).await;

    assert!(reloaded(&file).await.deleted_at.is_none());
    assert_eq!(references_of(&app, &a, &member).await.len(), 1);
    let file_url = format!("/api/workspaces/acme/files/{}", file.id);
    app.delete(file_url.as_str())
        .header("Accept", "application/json")
        .acting_as(&member)
        .await
        .assert_unprocessable();
    assert!(reloaded(&file).await.deleted_at.is_none());
}

// GIVEN a reference and then its issue is moved to the trash
// WHEN a member lists, adds, edits and removes references
// THEN the list still answers 200 with the reference
// AND adding, editing and removing are 404
#[laravel::test]
async fn a_trashed_issue_keeps_its_references_read_only(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    app.delete(issue_url("acme", &project, &issue))
        .acting_as(&member)
        .await
        .assert_ok();

    assert_eq!(references_of(&app, &issue, &member).await.len(), 1);
    refer_to_link(&app, &issue, &member, "https://example.com", "Spec")
        .await
        .assert_not_found();
    app.patch(reference_url("acme", &issue, &reference))
        .json(json!({ "summary": "x" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&member)
        .await
        .assert_not_found();
    assert_eq!(references_of(&app, &issue, &member).await.len(), 1);
}

// GIVEN an issue
// WHEN a reference is added, edited and removed
// THEN each write moves the workspace's last_sync_id by exactly one
// AND a refused write moves it by none
#[laravel::test]
async fn every_write_advances_the_sync_id(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    let before = last_sync_id(&workspace).await;
    refer_to_link(&app, &issue, &member, "javascript:x", "Bad")
        .await
        .assert_unprocessable();
    assert_eq!(last_sync_id(&workspace).await, before);

    let reference: Value = refer_to_link(&app, &issue, &member, "https://example.com", "Spec")
        .await
        .assert_created()
        .json();
    assert_eq!(last_sync_id(&workspace).await, before + 1);

    app.patch(reference_url("acme", &issue, &reference))
        .json(json!({ "summary": "x" }))
        .acting_as(&member)
        .await
        .assert_ok();
    assert_eq!(last_sync_id(&workspace).await, before + 2);

    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&member)
        .await
        .assert_no_content();
    assert_eq!(last_sync_id(&workspace).await, before + 3);
}

// GIVEN an issue that already holds the per-issue limit of references
// WHEN one more is added
// THEN the reply is 422 and the count stays at the limit
#[laravel::test]
async fn an_issue_holds_a_limited_number_of_references(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let (workspace_id, user_id, limit) = (workspace.id, member.id, REFERENCES_PER_ISSUE as i64);
    let issue_id: Uuid = issue["issue_id"].as_str().expect("an id").parse().expect("a uuid");
    db::query!(
        "WITH made AS (INSERT INTO \"references\" (id, workspace_id, url, name, kind, added_by, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, 'https://example.com/' || n, 'Link', 'link', {user_id}, now(), now() FROM generate_series(1, {limit}) n RETURNING id) INSERT INTO reference_targets (reference_id, issue_id, created_at) SELECT id, {issue_id}, now() FROM made"
    )
    .statement()
    .await
    .expect("seeded references");

    refer_to_link(&app, &issue, &member, "https://example.com/more", "More")
        .await
        .assert_unprocessable();

    assert_eq!(reference_rows().await, limit);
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

// GIVEN a file whose only reference was removed from its issue
// WHEN its uploader deletes the file
// THEN the reply is 204 and the orphan reference row is gone with the file
#[laravel::test]
async fn an_orphan_reference_does_not_block_deleting_its_file(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&member)
        .await
        .assert_no_content();

    app.delete(format!("/api/workspaces/acme/files/{}", file.id))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert_eq!(reference_rows().await, 0);
    assert!(File::find(file.id).await.expect("a query").is_none());
}

// GIVEN an orphan reference older than a day that the sweep already picked up
// WHEN an issue is added to it before the sweep deletes it
// THEN the reference and its file survive
#[laravel::test]
async fn a_reference_that_gained_a_target_survives_the_orphan_sweep(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let reference: Value = refer_to_file(&app, &issue, &member, &file)
        .await
        .assert_created()
        .json();
    app.delete(reference_url("acme", &issue, &reference))
        .acting_as(&member)
        .await
        .assert_no_content();
    app.travel(25.hours());
    let stale = Reference::first_where(Reference::file_id.eq(file.id))
        .await
        .expect("a query")
        .expect("a reference");
    let (reference_id, issue_id) = (
        stale.id,
        Uuid::parse_str(issue["issue_id"].as_str().expect("an id")).expect("a uuid"),
    );
    db::query!(
        "INSERT INTO reference_targets (reference_id, issue_id, created_at) VALUES ({reference_id}, {issue_id}, now())"
    )
    .statement()
    .await
    .expect("a target");

    delete_orphan_reference(&stale, laravel::now().minus(1.days()).timestamp())
        .await
        .expect("a sweep step");

    assert_eq!(reference_rows().await, 1);
    assert!(reloaded(&file).await.deleted_at.is_none());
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

// GIVEN a reference shared by a PAY issue and a WEB issue, and a key limited to PAY
// WHEN the key changes the reference on the PAY issue, or removes it
// THEN both replies are 404 and the reference keeps its name and both targets
#[laravel::test]
async fn a_limited_key_cannot_edit_a_reference_that_reaches_another_project(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let pay_issue = an_issue(&app, "acme", &pay, &member, "Pay").await;
    let web_issue = an_issue(&app, "acme", &web, &member, "Web").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let shared: Value = refer_to_file(&app, &pay_issue, &member, &file)
        .await
        .assert_created()
        .json();
    refer_to_file(&app, &web_issue, &member, &file).await.assert_created();
    let limited = a_key_limited_to(&app, &member, &pay).await;

    app.patch(reference_url("acme", &pay_issue, &shared))
        .json(json!({ "name": "Hijacked" }))
        .token(&limited)
        .await
        .assert_not_found();
    app.delete(reference_url("acme", &pay_issue, &shared))
        .token(&limited)
        .await
        .assert_not_found();

    assert_eq!(references_of(&app, &web_issue, &member).await[0]["name"], "a.png");
    assert_eq!(target_rows().await, 2);
}

// GIVEN a file already referenced by a WEB issue, and a key with no project limit
// WHEN the key posts that file_id on a PAY issue and renames the reference
// THEN the reply is 201 with the same reference, and the rename is 200
#[laravel::test]
async fn a_full_scope_key_still_reuses_a_reference_across_projects(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let pay_issue = an_issue(&app, "acme", &pay, &member, "Pay").await;
    let web_issue = an_issue(&app, "acme", &web, &member, "Web").await;
    let file = a_file_row(&workspace, &member, "a.png", "image/png").await;
    let on_web: Value = refer_to_file(&app, &web_issue, &member, &file)
        .await
        .assert_created()
        .json();
    let key = http::an_api_key(&app, &member, "write").await;

    let on_pay: Value = app
        .post(references_url("acme", &pay_issue))
        .json(json!({ "file_id": file.id }))
        .token(&key)
        .await
        .assert_created()
        .json();
    app.patch(reference_url("acme", &pay_issue, &on_pay))
        .json(json!({ "name": "Renamed" }))
        .token(&key)
        .await
        .assert_ok();

    assert_eq!(on_pay["reference_id"], on_web["reference_id"]);
    assert_eq!(target_rows().await, 2);
}
