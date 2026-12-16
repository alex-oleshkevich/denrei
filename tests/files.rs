#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::files::{IMAGE_LIMIT_BYTES, OTHER_LIMIT_BYTES, VIDEO_LIMIT_BYTES, purge_file, sweep_files};
use app::actions::trash::purge_trash;
use app::models::File;
use http::{
    a_comment, a_file_row, a_project, a_workspace_with_member, an_issue, an_uploaded_file, comments_url, confirm,
    fake_default_disk, file_with_id, issue_url, put_bytes, request_upload,
};
use laravel::db;
use laravel::model::update;
use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use roster::{a_user, a_workspace, join, join_disabled};
use serde_json::{Value, json};

const THREE_MB: usize = 3 * 1024 * 1024;
const SIX_MB: usize = 6 * 1024 * 1024;
const NAME_LIMIT: usize = 255;
const UPLOADS_PER_MINUTE: usize = 60;

fn file_url(file: &Value) -> String {
    format!(
        "/api/workspaces/acme/files/{}",
        file["file_id"].as_str().expect("a file id")
    )
}

// GIVEN a member and a 3 MB png
// WHEN the member asks for an upload URL, PUTs the bytes and confirms
// THEN the path is under the workspace and ends in .png
// AND the file row holds the real size, not the declared one
// AND asking for the file returns a URL that serves the png
#[laravel::test]
async fn an_upload_is_confirmed_with_its_real_size_and_downloads_from_a_signed_url(app: Application) {
    let disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;

    let upload = request_upload(&app, &member, "image/png", 1000).await;
    let path = upload["path"].as_str().expect("a path");
    assert!(path.starts_with(&format!("uploads/{}/{}/", workspace.id, member.id)));
    assert!(path.ends_with(".png"));
    assert_eq!(upload["upload"]["method"], "PUT");
    put_bytes(&app, &upload, THREE_MB).await;
    disk.assert_exists(path).await;

    let file = confirm(&app, &member, &upload["path"], "photo.png", "image/png")
        .await
        .assert_created()
        .json();
    assert_eq!(file["size"], THREE_MB);
    assert_eq!(file["name"], "photo.png");
    assert_eq!(file["mime"], "image/png");

    let link = app.get(file_url(&file)).acting_as(&member).await.assert_ok().json();
    assert_eq!(link["size"], THREE_MB);
    let download = app.get(link["url"].as_str().expect("a url")).await;
    download.assert_ok();
    download.assert_header("content-type", "image/png");
    assert_eq!(download.text().len(), THREE_MB);
    download.assert_header("content-disposition", "inline; filename=\"photo.png\"");
    download.assert_header("x-content-type-options", "nosniff");
    download.assert_header("content-security-policy", "sandbox; default-src 'none'");
    app.assert_database_count("files", 1).await;
}

// GIVEN a member with a pending upload and a confirmed file, and a colleague in the same workspace
// WHEN the colleague confirms the pending upload's path, and anyone confirms the confirmed file's path
// THEN every reply is 422 on path, whatever type is sent
// AND the pending object and the confirmed object are untouched
#[laravel::test]
async fn nobody_can_confirm_another_members_pending_upload_or_a_confirmed_file(app: Application) {
    let disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let pending = request_upload(&app, &member, "image/png", 10).await;
    put_bytes(&app, &pending, 10).await;
    an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;
    let confirmed = db::query!("SELECT path FROM files")
        .scalar::<String>()
        .await
        .expect("a path")
        .expect("a file row");

    for (user, path, mime) in [
        (&colleague, pending["path"].clone(), "image/png"),
        (&colleague, pending["path"].clone(), "video/mp4"),
        (&colleague, json!(confirmed), "image/png"),
        (&member, json!(confirmed), "image/png"),
        (&member, json!(confirmed), "video/mp4"),
    ] {
        confirm(&app, user, &path, "a.png", mime)
            .await
            .assert_unprocessable()
            .assert_invalid(&["path"]);
    }

    disk.assert_exists(pending["path"].as_str().expect("a path")).await;
    disk.assert_exists(&confirmed).await;
    app.assert_database_count("files", 1).await;
}

// GIVEN a workspace "acme" and a second workspace "globex"
// WHEN a member of acme confirms the path of an upload issued for globex
// AND confirms a path of their own workspace that was never issued
// THEN both replies are 422 on path and no file row is added
#[laravel::test]
async fn a_confirm_for_another_workspaces_path_is_refused(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let other_owner = a_user("globex@example.com").await;
    let globex = a_workspace(&other_owner, "globex").await;
    let foreign = format!("uploads/{}/{}/{}.png", globex.id, member.id, laravel::str::uuid());

    confirm(&app, &member, &json!(foreign), "x.png", "image/png")
        .await
        .assert_unprocessable()
        .assert_invalid(&["path"]);
    let never_issued = format!("uploads/{}/{}/{}.png", workspace.id, member.id, laravel::str::uuid());
    confirm(&app, &member, &json!(never_issued), "x.png", "image/png")
        .await
        .assert_unprocessable()
        .assert_invalid(&["path"]);
    confirm(&app, &member, &json!("uploads/../x.png"), "x.png", "image/png")
        .await
        .assert_unprocessable()
        .assert_invalid(&["path"]);

    app.assert_database_count("files", 0).await;
}

// GIVEN a pdf declared at 1 KB but uploaded as 6 MB, over the 5 MB limit for other files
// WHEN the member confirms it
// THEN the reply is 422 on size
// AND the stored object is deleted and no file row is added
#[laravel::test]
async fn a_confirmed_object_over_its_limit_is_refused_and_deleted(app: Application) {
    let disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let upload = request_upload(&app, &member, "application/pdf", 1024).await;
    put_bytes(&app, &upload, SIX_MB).await;

    confirm(&app, &member, &upload["path"], "scan.pdf", "application/pdf")
        .await
        .assert_unprocessable()
        .assert_invalid(&["size"]);

    disk.assert_missing(upload["path"].as_str().expect("a path")).await;
    app.assert_database_count("files", 0).await;
}

// GIVEN a file named foo.html with type text/html
// WHEN it is uploaded, confirmed and downloaded
// THEN the stored path has no extension
// AND the download is octet-stream with nosniff and a sandbox policy
#[laravel::test]
async fn an_html_upload_is_stored_without_an_extension_and_not_served_as_html(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let upload = request_upload(&app, &member, "text/html", 20).await;
    let path = upload["path"].as_str().expect("a path");
    assert!(!path.rsplit('/').next().expect("a file name").contains('.'));

    put_bytes(&app, &upload, 20).await;
    let file = confirm(&app, &member, &upload["path"], "foo.html", "text/html")
        .await
        .assert_created()
        .json();
    assert_eq!(file["mime"], "application/octet-stream");
    let link = app.get(file_url(&file)).acting_as(&member).await.assert_ok().json();

    app.get(link["url"].as_str().expect("a url"))
        .await
        .assert_ok()
        .assert_header("content-type", "application/octet-stream")
        .assert_header("x-content-type-options", "nosniff")
        .assert_header("content-security-policy", "sandbox; default-src 'none'");
}

// GIVEN a stranger and a disabled member of workspace "acme", which has a file
// WHEN each calls the upload, confirm, show and delete endpoints
// THEN every reply is 404
// AND a member of another workspace asking for acme's file by id also gets 404
#[laravel::test]
async fn files_are_invisible_to_strangers_and_disabled_members(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let file = an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let outsider = a_user("globex@example.com").await;
    a_workspace(&outsider, "globex").await;

    for user in [&stranger, &disabled] {
        app.post("/api/workspaces/acme/uploads")
            .json(json!({ "mime": "image/png", "size": 10 }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.post("/api/workspaces/acme/files")
            .json(json!({ "path": "uploads/x/y/z", "name": "a.png", "mime": "image/png" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.get(file_url(&file)).acting_as(user).await.assert_not_found();
        app.delete(file_url(&file)).acting_as(user).await.assert_not_found();
    }

    app.get(file_url(&file).replace("acme", "globex"))
        .acting_as(&outsider)
        .await
        .assert_not_found();
    app.delete(file_url(&file).replace("acme", "globex"))
        .acting_as(&outsider)
        .await
        .assert_not_found();
}

// GIVEN the limits 20 MB for images, 200 MB for video and 5 MB for anything else
// WHEN a member declares one byte over each limit
// THEN each reply is 422 on size and no URL is issued
// AND a declared size exactly at the limit gets an upload URL
#[laravel::test]
async fn a_declared_size_over_its_class_limit_is_refused_before_any_url_is_issued(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let limits = [
        ("image/png", IMAGE_LIMIT_BYTES),
        ("video/mp4", VIDEO_LIMIT_BYTES),
        ("application/pdf", OTHER_LIMIT_BYTES),
    ];

    for (mime, limit) in limits {
        let refused = app
            .post("/api/workspaces/acme/uploads")
            .json(json!({ "mime": mime, "size": limit + 1 }))
            .acting_as(&member)
            .await;
        refused.assert_unprocessable().assert_invalid(&["size"]);
        assert!(refused.json().get("upload").is_none());

        request_upload(&app, &member, mime, limit as usize).await;
    }
}

// GIVEN a type chosen by the client
// WHEN the member asks for an upload URL
// THEN a type that is empty, over 255 characters or not a lowercase MIME type is 422
// AND the extension comes from the allowlisted type: image/jpeg gets .jpg and text/html gets none
#[laravel::test]
async fn the_type_is_validated_and_decides_the_stored_extension(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let refused = [
        "",
        "image",
        "Image/PNG",
        "text/html; charset=utf-8",
        &format!("image/{}", "p".repeat(NAME_LIMIT)),
    ];
    for mime in refused {
        app.post("/api/workspaces/acme/uploads")
            .json(json!({ "mime": mime, "size": 1 }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["mime"]);
    }

    let jpeg = request_upload(&app, &member, "image/jpeg", 1).await;
    let html = request_upload(&app, &member, "text/html", 1).await;
    assert!(jpeg["path"].as_str().expect("a path").ends_with(".jpg"));
    assert!(
        !html["path"]
            .as_str()
            .expect("a path")
            .rsplit('/')
            .next()
            .expect("a file name")
            .contains('.')
    );
}

// GIVEN a confirmed file whose signed upload URL has not yet expired
// WHEN someone PUTs other bytes to that same URL after the confirm
// THEN the confirmed file still downloads its original bytes and keeps its size
#[laravel::test]
async fn a_reused_upload_url_cannot_change_a_confirmed_file(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let upload = request_upload(&app, &member, "image/png", 100).await;
    put_bytes(&app, &upload, 100).await;
    let file = confirm(&app, &member, &upload["path"], "a.png", "image/png")
        .await
        .assert_created()
        .json();

    put_bytes(&app, &upload, 7).await;

    let link = app.get(file_url(&file)).acting_as(&member).await.assert_ok().json();
    let download = app.get(link["url"].as_str().expect("a url")).await;
    download.assert_ok();
    assert_eq!(download.text().len(), 100);
    assert_eq!(link["size"], 100);
}

// GIVEN a member who asked for 60 upload URLs within the minute
// WHEN the member asks for another
// THEN the reply is 429
// AND a colleague in the same workspace still gets an upload URL
#[laravel::test]
async fn upload_urls_are_throttled_per_user(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    app.freeze_time();

    for _ in 0..UPLOADS_PER_MINUTE {
        request_upload(&app, &member, "image/png", 1).await;
    }

    app.post("/api/workspaces/acme/uploads")
        .json(json!({ "mime": "image/png", "size": 1 }))
        .acting_as(&member)
        .await
        .assert_too_many_requests();
    request_upload(&app, &colleague, "image/png", 1).await;
}

// GIVEN a file uploaded by one member
// WHEN another plain member deletes it, and then the uploader does
// THEN the other member gets 403 and the uploader gets 204
// AND the deleted file is then 404 and its row is kept
#[laravel::test]
async fn only_the_uploader_or_a_manager_deletes_a_file(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let file = an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;

    app.delete(file_url(&file))
        .acting_as(&colleague)
        .await
        .assert_forbidden();
    app.delete(file_url(&file)).acting_as(&member).await.assert_no_content();

    app.get(file_url(&file)).acting_as(&member).await.assert_not_found();
    app.assert_database_count("files", 0).await;
}

// GIVEN an upload that no issue body ever names
// WHEN 25 hours pass and the sweep runs
// THEN the file is marked deleted and its object is still there
// AND after another day and the next sweep, the object and the row are gone
#[laravel::test]
async fn an_unclaimed_upload_is_marked_deleted_after_a_day_and_purged_a_day_later(app: Application) {
    let disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let file = an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;
    let path = file_with_id(&file).await.path;

    app.travel(23.hours());
    sweep_files().await.expect("a sweep");
    assert!(file_with_id(&file).await.deleted_at.is_none());

    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    assert!(file_with_id(&file).await.deleted_at.is_some());
    disk.assert_exists(&path).await;

    app.travel(50.hours());
    sweep_files().await.expect("a sweep");
    disk.assert_missing(&path).await;
    app.assert_database_count("files", 0).await;
}

// GIVEN an issue and two uploaded files
// WHEN the description is saved naming file X, then saved naming only file Y, then saved naming nothing
// THEN X has the issue id after the first save and a deleted time after the second
// AND Y has the issue id after the second save and a deleted time after the third
// AND a save that does not touch the description leaves a claimed file alone
#[laravel::test]
async fn a_saved_description_claims_the_files_it_names_and_frees_the_ones_it_drops(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let x = an_uploaded_file(&app, &member, "x.png", "image/png", 10).await;
    let y = an_uploaded_file(&app, &member, "y.png", "image/png", 10).await;
    let save = async |description: String| {
        app.patch(issue_url("acme", &project, &issue))
            .json(json!({ "description": description }))
            .acting_as(&member)
            .await
            .assert_ok();
    };

    save(format!("see ![x](file:{})", x["file_id"].as_str().expect("an id"))).await;
    let claimed = file_with_id(&x).await;
    assert_eq!(
        claimed.issue_id.map(|id| id.to_string()),
        issue["issue_id"].as_str().map(str::to_owned)
    );
    assert!(claimed.deleted_at.is_none());

    save(format!("see ![y](file:{})", y["file_id"].as_str().expect("an id"))).await;
    assert!(file_with_id(&x).await.deleted_at.is_some());
    assert!(file_with_id(&y).await.issue_id.is_some());
    assert!(file_with_id(&y).await.deleted_at.is_none());

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "title": "Pay again" }))
        .acting_as(&member)
        .await
        .assert_ok();
    assert!(file_with_id(&y).await.deleted_at.is_none());

    save("no files".to_owned()).await;
    assert!(file_with_id(&y).await.deleted_at.is_some());
}

// GIVEN a file of workspace "globex" and an issue in workspace "acme"
// WHEN the issue's description names that file id
// THEN the file stays unclaimed
#[laravel::test]
async fn a_body_naming_another_workspaces_file_does_not_claim_it(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let other_owner = a_user("other@example.com").await;
    let other_workspace = a_workspace(&other_owner, "globex").await;
    let foreign = a_file_row(&other_workspace, &other_owner, "photo.png", "image/png").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "description": format!("![x](file:{})", foreign.id) }))
        .acting_as(&member)
        .await
        .assert_ok();

    let foreign = File::find(foreign.id).await.expect("a query").expect("a file row");
    assert!(foreign.issue_id.is_none());
}

// GIVEN a pending upload object and a confirmed file
// WHEN the sweep runs right away
// THEN both objects stay
// AND WHEN two hours pass and the sweep runs again
// THEN the pending object is deleted and the confirmed file's object stays
#[laravel::test]
async fn a_pending_upload_object_is_deleted_after_its_window_and_a_fresh_one_stays(app: Application) {
    let disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let confirmed = an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;
    let confirmed_path = file_with_id(&confirmed).await.path;
    let pending = request_upload(&app, &member, "image/png", 10).await;
    put_bytes(&app, &pending, 10).await;
    let pending_path = pending["path"].as_str().expect("a path");
    assert!(pending_path.starts_with(&format!("uploads/{}/", workspace.id)));

    sweep_files().await.expect("a sweep");
    disk.assert_exists(pending_path).await;
    disk.assert_exists(&confirmed_path).await;

    app.travel(2.hours());
    sweep_files().await.expect("a sweep");
    disk.assert_missing(pending_path).await;
    disk.assert_exists(&confirmed_path).await;
}

// GIVEN a member's comment file that was freed and swept, and a colleague's free pending upload
// WHEN another member saves an issue description naming both
// THEN the swept file stays deleted and unclaimed
// AND the free upload is not claimed by the issue
// AND the colleague's own description naming their own free upload does claim it
#[laravel::test]
async fn an_issue_body_only_claims_the_editors_own_free_uploads(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, author) = a_workspace_with_member().await;
    let editor = a_user("editor@example.com").await;
    join(&workspace, &editor, "member").await;
    let project = a_project(&app, "acme", &author, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &author, "Pay").await;
    let swept = an_uploaded_file(&app, &author, "s.png", "image/png", 10).await;
    let comment = a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &author,
        json!({ "body": "Look", "file_ids": [swept["file_id"]] }),
    )
    .await;
    app.delete(format!(
        "{}/{}",
        comments_url("acme", &project, &issue),
        comment["comment_id"].as_str().expect("a comment id")
    ))
    .acting_as(&author)
    .await
    .assert_no_content();
    app.travel(31.days());
    purge_trash().await.expect("a purge");
    sweep_files().await.expect("a sweep");
    let pending = an_uploaded_file(&app, &author, "p.png", "image/png", 10).await;
    let own = an_uploaded_file(&app, &editor, "o.png", "image/png", 10).await;
    let description = format!(
        "![s](file:{}) ![p](file:{}) ![o](file:{})",
        swept["file_id"].as_str().expect("an id"),
        pending["file_id"].as_str().expect("an id"),
        own["file_id"].as_str().expect("an id")
    );

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "description": description }))
        .acting_as(&editor)
        .await
        .assert_ok();

    let swept = file_with_id(&swept).await;
    assert!(swept.issue_id.is_none());
    assert!(swept.deleted_at.is_some());
    assert!(file_with_id(&pending).await.issue_id.is_none());
    assert!(file_with_id(&own).await.issue_id.is_some());
}

// GIVEN a member's upload that an admin deleted explicitly
// WHEN the uploader adds it as an issue reference and names it in the issue description
// THEN the reference is refused with 422
// AND the file is gone and attached to nothing
#[laravel::test]
async fn an_explicitly_deleted_file_cannot_be_revived_by_its_uploader(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, author) = a_workspace_with_member().await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &author, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &author, "Pay").await;
    let file = an_uploaded_file(&app, &author, "x.png", "image/png", 10).await;
    app.delete(file_url(&file)).acting_as(&admin).await.assert_no_content();

    app.post(format!("{}/references", issue_url("acme", &project, &issue)))
        .json(json!({ "file_id": file["file_id"] }))
        .acting_as(&author)
        .await
        .assert_unprocessable();
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "description": format!("![x](file:{})", file["file_id"].as_str().expect("an id")) }))
        .acting_as(&author)
        .await
        .assert_ok();

    app.assert_database_count("files", 0).await;
}

// GIVEN a file row marked deleted two days ago, read by the purge before an upload revived it
// WHEN the purge step runs on the stale row
// THEN the row and its object survive
#[laravel::test]
async fn a_revived_file_survives_a_purge_that_picked_it_up_earlier(app: Application) {
    let disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let file = an_uploaded_file(&app, &member, "a.png", "image/png", 10).await;
    let mut stale = file_with_id(&file).await;
    let path = stale.path.clone();
    let deleted_at: Option<Timestamp> = Some(laravel::now().minus(2.days()).timestamp());
    update!(stale { deleted_at }).await.expect("marked");
    let stale = file_with_id(&file).await;
    let mut revived = file_with_id(&file).await;
    let deleted_at: Option<Timestamp> = None;
    update!(revived { deleted_at }).await.expect("revived");

    purge_file(stale, laravel::now().minus(1.days()).timestamp())
        .await
        .expect("a purge step");

    assert!(File::find(revived.id).await.expect("a query").is_some());
    disk.assert_exists(&path).await;
}

// GIVEN issue A that claims file X and issue B whose description names X
// WHEN A drops X and the sweep runs a day later
// THEN X is not marked deleted and a member can still read it
// AND once B drops X too, A's next save marks X deleted
#[laravel::test]
async fn a_file_named_by_another_issue_is_kept_until_no_issue_names_it(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue_a = an_issue(&app, "acme", &project, &member, "A").await;
    let issue_b = an_issue(&app, "acme", &project, &member, "B").await;
    let x = an_uploaded_file(&app, &member, "x.png", "image/png", 10).await;
    let link = format!("![x](file:{})", x["file_id"].as_str().expect("an id"));
    let save = async |issue: &Value, description: &str| {
        app.patch(issue_url("acme", &project, issue))
            .json(json!({ "description": description }))
            .acting_as(&member)
            .await
            .assert_ok();
    };
    save(&issue_a, &link).await;
    save(&issue_b, &link).await;

    save(&issue_a, "").await;
    app.travel(25.hours());
    sweep_files().await.expect("a sweep");

    assert!(file_with_id(&x).await.deleted_at.is_none());
    app.get(file_url(&x)).acting_as(&member).await.assert_ok();

    save(&issue_b, "").await;
    save(&issue_a, "again").await;

    assert!(file_with_id(&x).await.deleted_at.is_some());
}
