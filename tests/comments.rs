#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::actions::files::sweep_files;
use app::models::User;
use http::{
    a_comment, a_file_row, a_project, a_workspace_with_member, an_issue, an_uploaded_file, comments_url,
    fake_default_disk, file_with_id, issue_url,
};
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, join_disabled, last_sync_id};
use serde_json::{Value, json};

const THUMBS_UP: &str = "%F0%9F%91%8D";

fn reaction_url(comments: &str, comment: &Value, emoji: &str) -> String {
    format!(
        "{comments}/{}/reactions/{emoji}",
        comment["comment_id"].as_str().expect("a comment id")
    )
}

fn comment_url(comments: &str, comment: &Value) -> String {
    format!("{comments}/{}", comment["comment_id"].as_str().expect("a comment id"))
}

async fn list(app: &Application, url: String, user: &User) -> Vec<Value> {
    app.get(url)
        .acting_as(user)
        .await
        .assert_ok()
        .json()
        .as_array()
        .expect("a list")
        .clone()
}

// GIVEN a comment and a reply to it
// WHEN a member replies to the reply
// THEN the reply is 422 on parent_id and no comment is added
// AND a reply to a comment of another issue is also 422 on parent_id
#[laravel::test]
async fn a_reply_to_a_reply_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let other = an_issue(&app, "acme", &project, &member, "Other").await;
    let url = comments_url("acme", &project, &issue);
    let root = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Root" })).await;
    let reply = a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &member,
        json!({ "body": "Reply", "parent_id": root["comment_id"] }),
    )
    .await;
    assert_eq!(reply["parent_id"], root["comment_id"]);

    app.post(url)
        .json(json!({ "body": "Deep", "parent_id": reply["comment_id"] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["parent_id"]);
    app.post(comments_url("acme", &project, &other))
        .json(json!({ "body": "Cross", "parent_id": root["comment_id"] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["parent_id"]);

    app.assert_database_count("comments", 2).await;
}

// GIVEN a comment and a second member
// WHEN both react with a thumbs up and the first reacts again
// THEN the list shows the thumbs up held by both, in order, once each
// AND removing a reaction takes only that member's
#[laravel::test]
async fn reactions_are_listed_per_emoji_and_are_idempotent(app: Application) {
    let (workspace, first) = a_workspace_with_member().await;
    let second = a_user("second@example.com").await;
    join(&workspace, &second, "member").await;
    let project = a_project(&app, "acme", &first, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &first, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let comment = a_comment(&app, "acme", &project, &issue, &first, json!({ "body": "Nice" })).await;
    let thumbs_up = reaction_url(&url, &comment, THUMBS_UP);

    for user in [&first, &second, &first] {
        app.put(thumbs_up.clone()).acting_as(user).await.assert_ok();
    }
    app.put(reaction_url(&url, &comment, "%E2%9D%A4%EF%B8%8F"))
        .acting_as(&second)
        .await
        .assert_ok();

    let comments = list(&app, url.clone(), &first).await;
    assert_eq!(
        comments[0]["reactions"],
        json!({ "👍": [first.id, second.id], "❤️": [second.id] })
    );

    app.delete(thumbs_up).acting_as(&first).await.assert_ok();

    let comments = list(&app, url.clone(), &first).await;
    assert_eq!(
        comments[0]["reactions"],
        json!({ "👍": [second.id], "❤️": [second.id] })
    );
}

// GIVEN a comment
// WHEN a member reacts with an emoji outside the set, or posts a body of 100001 characters, or only spaces
// THEN each reply is 422 and nothing is written
#[laravel::test]
async fn a_bad_emoji_or_body_is_refused_and_nothing_is_written(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "  Nice  " })).await;
    assert_eq!(comment["body"], "Nice");

    app.put(reaction_url(&url, &comment, "%F0%9F%92%A9"))
        .json(json!({}))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["emoji"]);
    for body in ["x".repeat(100_001), "   ".to_owned()] {
        app.post(url.clone())
            .json(json!({ "body": body }))
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&["body"]);
    }

    app.assert_database_count("comments", 1).await;
    app.assert_database_count("comment_reactions", 0).await;
}

// GIVEN a comment by a member with a reply by another, and an admin
// WHEN a plain member who wrote neither deletes it
// THEN the reply is 403
// AND WHEN the author deletes their reply it is trashed
// AND WHEN the admin deletes the root, the root is trashed
#[laravel::test]
async fn only_the_author_or_an_admin_can_delete(app: Application) {
    let (workspace, author) = a_workspace_with_member().await;
    let bystander = a_user("bystander@example.com").await;
    join(&workspace, &bystander, "member").await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &author, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &author, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let root = a_comment(&app, "acme", &project, &issue, &author, json!({ "body": "Root" })).await;
    let reply = a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &bystander,
        json!({ "body": "Reply", "parent_id": root["comment_id"] }),
    )
    .await;

    app.delete(comment_url(&url, &root))
        .acting_as(&bystander)
        .await
        .assert_forbidden();
    app.assert_database_count("comments", 2).await;

    app.delete(comment_url(&url, &reply))
        .acting_as(&bystander)
        .await
        .assert_no_content();
    app.assert_database_count("comments", 2).await;
    assert_eq!(list(&app, url.clone(), &author).await.len(), 1);

    a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &bystander,
        json!({ "body": "Again", "parent_id": root["comment_id"] }),
    )
    .await;
    app.delete(comment_url(&url, &root))
        .acting_as(&admin)
        .await
        .assert_no_content();

    app.assert_database_count("comments", 3).await;
    assert!(list(&app, url.clone(), &admin).await.is_empty());
}

// GIVEN a comment with a reply, both trashed by an admin
// WHEN the author tries to restore the comment, and then the admin does
// THEN the author is 403 and both stay trashed, and the admin's restore brings both back and clears deleted_by
#[laravel::test]
async fn only_an_admin_restores_what_an_admin_trashed(app: Application) {
    let (workspace, author) = a_workspace_with_member().await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &author, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &author, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let root = a_comment(&app, "acme", &project, &issue, &author, json!({ "body": "Root" })).await;
    a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &author,
        json!({ "body": "Reply", "parent_id": root["comment_id"] }),
    )
    .await;
    app.delete(comment_url(&url, &root))
        .acting_as(&admin)
        .await
        .assert_no_content();

    app.post(format!("{}/restore", comment_url(&url, &root)))
        .acting_as(&author)
        .await
        .assert_forbidden();
    assert!(list(&app, url.clone(), &author).await.is_empty());
    app.assert_database_has("comments", json!({ "body": "Reply", "deleted_by": admin.id }))
        .await;

    app.post(format!("{}/restore", comment_url(&url, &root)))
        .acting_as(&admin)
        .await
        .assert_no_content();
    assert_eq!(list(&app, url.clone(), &author).await.len(), 2);
    app.assert_database_missing("comments", json!({ "deleted_by": admin.id }))
        .await;
}

// GIVEN a comment with a reply, and a member who wrote neither
// WHEN the author deletes the comment and restores it
// THEN the row keeps its deleted_at, the list drops both, and the restore brings both back
// AND WHEN the other member edits it the reply is 403, and WHEN the author edits it the body changes
#[laravel::test]
async fn a_comment_is_trashed_restored_and_edited(app: Application) {
    let (workspace, author) = a_workspace_with_member().await;
    let other = a_user("other@example.com").await;
    join(&workspace, &other, "member").await;
    let project = a_project(&app, "acme", &author, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &author, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let root = a_comment(&app, "acme", &project, &issue, &author, json!({ "body": "Root" })).await;
    a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &other,
        json!({ "body": "Reply", "parent_id": root["comment_id"] }),
    )
    .await;

    app.delete(comment_url(&url, &root))
        .acting_as(&author)
        .await
        .assert_no_content();
    app.assert_database_count("comments", 2).await;
    assert!(list(&app, url.clone(), &author).await.is_empty());

    app.post(format!("{}/restore", comment_url(&url, &root)))
        .acting_as(&author)
        .await
        .assert_no_content();
    assert_eq!(list(&app, url.clone(), &author).await.len(), 2);

    app.patch(comment_url(&url, &root))
        .json(json!({ "body": "Edited" }))
        .acting_as(&other)
        .await
        .assert_forbidden();
    let edited: Value = app
        .patch(comment_url(&url, &root))
        .json(json!({ "body": "Edited" }))
        .acting_as(&author)
        .await
        .assert_ok()
        .json();
    assert_eq!(edited["body"], "Edited");
}

// GIVEN a comment on an issue of "acme"
// WHEN a disabled member or a stranger reads, posts, reacts or deletes
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn strangers_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;
    let stranger = a_user("stranger@example.com").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Mine" })).await;

    for user in [&disabled, &stranger] {
        app.get(url.clone()).acting_as(user).await.assert_not_found();
        app.post(url.clone())
            .json(json!({ "body": "Hi" }))
            .acting_as(user)
            .await
            .assert_not_found();
        app.put(reaction_url(&url, &comment, THUMBS_UP))
            .acting_as(user)
            .await
            .assert_not_found();
        app.delete(comment_url(&url, &comment))
            .acting_as(user)
            .await
            .assert_not_found();
    }

    app.assert_database_count("comments", 1).await;
    app.assert_database_count("comment_reactions", 0).await;
}

// GIVEN a comment on issue PAY-1, a second issue PAY-2, and an issue with a comment in "beta"
// WHEN a member of "acme" reacts to or deletes the comment through PAY-2, or uses the "beta" ids
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn ids_from_another_issue_or_workspace_get_404(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let owner = a_user("beta-owner@example.com").await;
    a_workspace(&owner, "beta").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let other = an_issue(&app, "acme", &project, &member, "Other").await;
    let url = comments_url("acme", &project, &issue);
    let other_url = comments_url("acme", &project, &other);
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Mine" })).await;
    let foreign_project = a_project(&app, "beta", &owner, "API").await;
    let foreign_issue = an_issue(&app, "beta", &foreign_project, &owner, "Theirs").await;
    let foreign_url = comments_url("beta", &foreign_project, &foreign_issue);
    let foreign = a_comment(
        &app,
        "beta",
        &foreign_project,
        &foreign_issue,
        &owner,
        json!({ "body": "Theirs" }),
    )
    .await;

    app.put(reaction_url(&other_url, &comment, THUMBS_UP))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(comment_url(&other_url, &comment))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.put(reaction_url(&url, &foreign, THUMBS_UP))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.get(foreign_url).acting_as(&member).await.assert_not_found();

    app.assert_database_count("comments", 2).await;
    app.assert_database_count("comment_reactions", 0).await;
}

// GIVEN a member, a comment and a reaction on an issue
// WHEN the member posts, reacts, repeats the reaction, unreacts, repeats that, and deletes the comment
// THEN each real change moves the workspace's sync id by one and each repeat leaves it alone
#[laravel::test]
async fn only_real_changes_are_recorded(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let mut sync_id = last_sync_id(&workspace).await;

    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Nice" })).await;
    sync_id += 1;
    assert_eq!(last_sync_id(&workspace).await, sync_id);

    let thumbs_up = reaction_url(&url, &comment, THUMBS_UP);
    for (is_put, moves) in [(true, 1), (true, 0), (false, 1), (false, 0)] {
        let request = if is_put {
            app.put(thumbs_up.clone())
        } else {
            app.delete(thumbs_up.clone())
        };
        request.acting_as(&member).await.assert_ok();
        sync_id += moves;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }

    app.delete(comment_url(&url, &comment))
        .acting_as(&member)
        .await
        .assert_no_content();
    assert_eq!(last_sync_id(&workspace).await, sync_id + 1);
}

// GIVEN an issue in the trash with a comment and a reaction
// WHEN a member lists its comments, posts, reacts, unreacts or deletes the comment
// THEN listing works and every write is 404, leaving the comment and reaction as they were
#[laravel::test]
async fn a_trashed_issue_keeps_its_comments_read_only(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let url = comments_url("acme", &project, &issue);
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Nice" })).await;
    let thumbs_up = reaction_url(&url, &comment, THUMBS_UP);
    app.put(thumbs_up.clone()).acting_as(&member).await.assert_ok();
    app.delete(issue_url("acme", &project, &issue))
        .acting_as(&member)
        .await
        .assert_ok();
    let sync_id = last_sync_id(&workspace).await;

    assert_eq!(list(&app, url.clone(), &member).await.len(), 1);
    app.post(url.clone())
        .json(json!({ "body": "Late" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.put(reaction_url(&url, &comment, "%F0%9F%8E%89"))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(thumbs_up).acting_as(&member).await.assert_not_found();
    app.delete(comment_url(&url, &comment))
        .acting_as(&member)
        .await
        .assert_not_found();

    app.assert_database_count("comments", 1).await;
    app.assert_database_count("comment_reactions", 1).await;
    assert_eq!(last_sync_id(&workspace).await, sync_id);
}

fn file_id(file: &Value) -> Value {
    file["file_id"].clone()
}

fn id_text(value: &Value) -> &str {
    value.as_str().expect("an id")
}

// GIVEN two files the member uploaded
// WHEN the member posts a comment with both file ids
// THEN both file rows belong to the comment
// AND the reply and the comment list show both files
#[laravel::test]
async fn a_comment_attaches_the_files_it_is_posted_with(app: Application) {
    let _disk = fake_default_disk();
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let x = an_uploaded_file(&app, &member, "x.png", "image/png", 10).await;
    let y = an_uploaded_file(&app, &member, "y.png", "image/png", 10).await;

    let comment = a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &member,
        json!({ "body": "Look", "file_ids": [x["file_id"], y["file_id"]] }),
    )
    .await;

    for file in [&x, &y] {
        let row = file_with_id(file).await;
        assert_eq!(
            row.comment_id.map(|id| id.to_string()).as_deref(),
            comment["comment_id"].as_str()
        );
    }
    let listed = list(&app, comments_url("acme", &project, &issue), &member).await;
    let names: Vec<&str> = listed[0]["files"]
        .as_array()
        .expect("files")
        .iter()
        .map(|file| file["name"].as_str().expect("a name"))
        .collect();
    assert_eq!(names, ["x.png", "y.png"]);
    assert_eq!(comment["files"].as_array().expect("files").len(), 2);
}

// GIVEN a file of another workspace that the member uploaded, a file a colleague uploaded, a file another comment holds,
// a referenced file, a file an issue holds and a deleted file
// WHEN a member posts a comment naming each of them in file_ids
// THEN every reply is 422 on file_ids and no comment is added
#[laravel::test]
async fn files_that_are_not_the_callers_free_uploads_are_refused(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let other_owner = a_user("other@example.com").await;
    let other_workspace = a_workspace(&other_owner, "globex").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let foreign = a_file_row(&other_workspace, &member, "a.png", "image/png").await;
    let theirs = an_uploaded_file(&app, &colleague, "t.png", "image/png", 10).await;
    let held = an_uploaded_file(&app, &member, "h.png", "image/png", 10).await;
    let referenced = an_uploaded_file(&app, &member, "r.png", "image/png", 10).await;
    a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &member,
        json!({ "body": "First", "file_ids": [held["file_id"]] }),
    )
    .await;
    app.post(format!("{}/references", issue_url("acme", &project, &issue)))
        .json(json!({ "file_id": referenced["file_id"] }))
        .acting_as(&member)
        .await
        .assert_created();
    let in_issue = an_uploaded_file(&app, &member, "i.png", "image/png", 10).await;
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "description": format!("![i](file:{})", id_text(&in_issue["file_id"])) }))
        .acting_as(&member)
        .await
        .assert_ok();
    let deleted = an_uploaded_file(&app, &member, "d.png", "image/png", 10).await;
    app.delete(format!("/api/workspaces/acme/files/{}", id_text(&deleted["file_id"])))
        .acting_as(&member)
        .await
        .assert_no_content();

    for file_ids in [
        json!([foreign.id]),
        json!([file_id(&theirs)]),
        json!([file_id(&held)]),
        json!([file_id(&referenced)]),
        json!([file_id(&in_issue)]),
        json!([file_id(&deleted)]),
    ] {
        app.post(comments_url("acme", &project, &issue))
            .json(json!({ "body": "Again", "file_ids": file_ids }))
            .acting_as(&member)
            .await
            .assert_unprocessable();
    }

    app.assert_database_count("comments", 1).await;
    assert!(file_with_id(&theirs).await.comment_id.is_none());
}

// GIVEN a file the member uploaded and a file a colleague uploaded
// WHEN the member posts a comment whose body names both as file:<id>
// THEN the member's own file belongs to the comment and survives the sweep
// AND the colleague's file is not claimed and the post still succeeds
#[laravel::test]
async fn a_body_claims_only_the_commenters_own_free_uploads(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let colleague = a_user("colleague@example.com").await;
    join(&workspace, &colleague, "member").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let mine = an_uploaded_file(&app, &member, "m.png", "image/png", 10).await;
    let theirs = an_uploaded_file(&app, &colleague, "t.png", "image/png", 10).await;
    let body = format!(
        "![m](file:{}) ![t](file:{})",
        id_text(&mine["file_id"]),
        id_text(&theirs["file_id"])
    );

    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": body })).await;

    assert_eq!(comment["files"].as_array().expect("files").len(), 1);
    app.travel(25.hours());
    sweep_files().await.expect("a sweep");
    assert!(file_with_id(&mine).await.deleted_at.is_none());
    assert!(file_with_id(&theirs).await.comment_id.is_none());
    assert!(file_with_id(&theirs).await.deleted_at.is_some());
}

// GIVEN 21 files the member uploaded
// WHEN the member posts a comment naming all 21 in file_ids, or 10 in file_ids and 11 in the body
// THEN both replies are 422 and no comment is added
// AND a comment with 20 files is created
#[laravel::test]
async fn a_comment_holds_at_most_20_files_picked_or_named(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let mut ids = Vec::new();
    for _ in 0..21 {
        ids.push(
            a_file_row(&workspace, &member, "a.png", "image/png")
                .await
                .id
                .to_string(),
        );
    }
    let named: String = ids[10..].iter().map(|id| format!("file:{id} ")).collect();
    let url = comments_url("acme", &project, &issue);

    for body in [
        json!({ "body": "Many", "file_ids": ids }),
        json!({ "body": named, "file_ids": ids[..10] }),
    ] {
        app.post(url.clone())
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable();
    }
    app.assert_database_count("comments", 0).await;

    app.post(url)
        .json(json!({ "body": "Twenty", "file_ids": ids[..20] }))
        .acting_as(&member)
        .await
        .assert_created();
}

// GIVEN a comment with a file
// WHEN the uploader deletes the file
// THEN the workspace sync id advances
// AND the comment list no longer shows the file
#[laravel::test]
async fn deleting_a_comments_file_updates_the_comment(app: Application) {
    let _disk = fake_default_disk();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let file = an_uploaded_file(&app, &member, "x.png", "image/png", 10).await;
    a_comment(
        &app,
        "acme",
        &project,
        &issue,
        &member,
        json!({ "body": "Look", "file_ids": [file_id(&file)] }),
    )
    .await;
    let before = last_sync_id(&workspace).await;

    app.delete(format!("/api/workspaces/acme/files/{}", id_text(&file["file_id"])))
        .acting_as(&member)
        .await
        .assert_no_content();

    assert_eq!(last_sync_id(&workspace).await, before + 1);
    let listed = list(&app, comments_url("acme", &project, &issue), &member).await;
    assert!(listed[0]["files"].as_array().expect("files").is_empty());
}

// GIVEN a member on an issue
// WHEN they post a comment whose body holds a NUL character
// THEN the reply is 400 and no comment is stored
#[laravel::test]
async fn a_nul_character_in_a_request_is_a_bad_request(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;

    app.post(comments_url("acme", &project, &issue))
        .json(json!({ "body": "a\u{0}b" }))
        .acting_as(&member)
        .await
        .assert_bad_request();

    app.assert_database_count("comments", 0).await;
}

// GIVEN a page "Launch" in "acme", and an issue
// WHEN a member comments with a body of 99,990 characters ending in [[Launch]]
// THEN the reply is 422 on body, because the link makes the body longer than 100,000 characters
#[laravel::test]
async fn a_comment_over_the_limit_once_linked_is_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Launch" }))
        .acting_as(&member)
        .await
        .assert_created();

    app.post(comments_url("acme", &project, &issue))
        .json(json!({ "body": format!("{}[[Launch]]", "x".repeat(99_990)) }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["body"]);
}
