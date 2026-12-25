use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use http::{a_project, an_api_key, an_issue, fake_default_disk, put_bytes, request_upload};
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

const SIZE: usize = 16;
const UPLOADS_PER_MINUTE: usize = 60;

// GIVEN DEN-1 and a write key
// WHEN I call reference_upload, send the bytes, call reference_add with the path, then issue_get
// THEN issue_get shows one image reference with a download_url that serves the bytes
// AND after reference_remove issue_get shows none
#[laravel::test]
async fn an_agent_attaches_a_file_and_removes_it(app: Application) {
    let _disk = fake_default_disk();
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let get = json!({ "key": "DEN-1" });

    let upload = tool(
        &app,
        &token,
        "reference_upload",
        json!({ "key": "DEN-1", "mime": "image/png", "size": SIZE }),
    )
    .await["structuredContent"]
        .clone();
    put_bytes(&app, &upload, SIZE).await;
    let added = tool(
        &app,
        &token,
        "reference_add",
        json!({ "key": "DEN-1", "path": upload["path"], "name": "Shot", "summary": "The bug" }),
    )
    .await;

    let issue = tool(&app, &token, "issue_get", get.clone()).await;
    let reference = &issue["structuredContent"]["references"][0];
    assert_eq!(
        reference["reference_id"],
        added["structuredContent"]["reference"]["reference_id"]
    );
    assert_eq!(reference["kind"], "image");
    assert_eq!(reference["summary"], "The bug");
    let download_url = reference["download_url"].as_str().expect("a download url");
    app.get(download_url).await.assert_ok().assert_see(&"x".repeat(SIZE));

    tool(
        &app,
        &token,
        "reference_remove",
        json!({ "key": "DEN-1", "reference_id": reference["reference_id"] }),
    )
    .await;

    let issue = tool(&app, &token, "issue_get", get).await;
    assert_eq!(issue["structuredContent"]["references"], Value::Array(Vec::new()));
}

// GIVEN an upload path of another member, and one of another workspace
// WHEN I call reference_add with each
// THEN both are "path: The path is not an upload of this workspace."
#[laravel::test]
async fn a_path_of_another_uploader_is_refused(app: Application) {
    let _disk = fake_default_disk();
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let of_member = request_upload(&app, &member, "image/png", SIZE).await;
    put_bytes(&app, &of_member, SIZE).await;
    let of_elsewhere = json!(format!(
        "uploads/00000000-0000-0000-0000-000000000001/{}/00000000-0000-0000-0000-000000000002.png",
        owner.id
    ));

    for path in [&of_member["path"], &of_elsewhere] {
        let refused = tool(
            &app,
            &token,
            "reference_add",
            json!({ "key": "DEN-1", "path": path, "name": "Shot" }),
        )
        .await;

        assert_eq!(
            failure_text(&refused),
            "path: The path is not an upload of this workspace."
        );
    }
}

// GIVEN a user who asked for 60 upload URLs within the minute with one key
// WHEN the user asks for another with a second key
// THEN it is refused with "Too many requests. Try again later."
#[laravel::test]
async fn upload_urls_are_limited_per_user_across_keys(app: Application) {
    let _disk = fake_default_disk();
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let first_key = an_api_key(&app, &owner, "write").await;
    let second_key = an_api_key(&app, &owner, "write").await;
    let upload = json!({ "key": "DEN-1", "mime": "image/png", "size": SIZE });
    app.freeze_time();

    for _ in 0..UPLOADS_PER_MINUTE {
        let allowed = tool(&app, &first_key, "reference_upload", upload.clone()).await;
        assert!(allowed["structuredContent"]["path"].is_string());
    }

    let refused = tool(&app, &second_key, "reference_upload", upload).await;
    assert_eq!(failure_text(&refused), "Too many requests. Try again later.");
}
