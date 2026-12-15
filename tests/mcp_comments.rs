#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use http::{a_project, an_api_key, an_issue};
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

struct Site {
    app: Application,
    owner: String,
    member: String,
    outsider: String,
    epic_id: String,
}

fn structured(result: &Value) -> &Value {
    &result["structuredContent"]
}

fn comment_id(result: &Value) -> String {
    structured(result)["comment"]["comment_id"]
        .as_str()
        .expect("an id")
        .to_owned()
}

async fn a_site(app: Application) -> Site {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let epic: Value = app
        .post(format!(
            "/api/workspaces/acme/projects/{}/epics",
            project["project_id"].as_str().expect("an id")
        ))
        .json(json!({ "title": "Epic", "hue": "blue" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let stranger = a_user("stranger@example.com").await;
    a_workspace(&stranger, "other").await;
    let outsider: Value = app
        .post("/api/workspaces/other/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .acting_as(&stranger)
        .await
        .assert_created()
        .json();

    Site {
        owner: an_api_key(&app, &owner, "write").await,
        member: an_api_key(&app, &member, "write").await,
        outsider: outsider["token"].as_str().expect("a token").to_owned(),
        epic_id: epic["epic_id"].as_str().expect("an id").to_owned(),
        app,
    }
}

impl Site {
    async fn owner_calls(&self, name: &str, arguments: Value) -> Value {
        tool(&self.app, &self.owner, name, arguments).await
    }

    async fn member_calls(&self, name: &str, arguments: Value) -> Value {
        tool(&self.app, &self.member, name, arguments).await
    }
}

// GIVEN a write key, an issue DEN-1 and an epic
// WHEN comment_create is called with an epic_id, with a key, with both and with neither
// THEN the epic and issue comments are created and both and neither fail
#[laravel::test]
async fn a_comment_goes_on_an_epic_or_an_issue(app: Application) {
    let site = a_site(app).await;

    let on_epic = site
        .owner_calls(
            "comment_create",
            json!({ "epic_id": site.epic_id, "body": "On the epic" }),
        )
        .await;
    let on_issue = site
        .owner_calls("comment_create", json!({ "key": "DEN-1", "body": "On the issue" }))
        .await;
    let both = site
        .owner_calls(
            "comment_create",
            json!({ "key": "DEN-1", "epic_id": site.epic_id, "body": "Both" }),
        )
        .await;
    let neither = site.owner_calls("comment_create", json!({ "body": "None" })).await;

    assert_eq!(structured(&on_epic)["comment"]["body"], "On the epic");
    assert_eq!(structured(&on_issue)["comment"]["body"], "On the issue");
    assert_eq!(failure_text(&both), "Give a key or an epic_id.");
    assert_eq!(failure_text(&neither), "Give a key or an epic_id.");
}

// GIVEN 120 comments on DEN-1 and a trashed one
// WHEN comment_list is called with the cursor until it ends, and with trashed only
// THEN the pages hold 50, 50 and 20 comments and the trashed list holds the trashed one
#[laravel::test]
async fn comments_are_listed_in_pages_with_a_trashed_filter(app: Application) {
    let site = a_site(app).await;
    for number in 0..120 {
        site.owner_calls(
            "comment_create",
            json!({ "key": "DEN-1", "body": format!("Comment {number}") }),
        )
        .await;
    }
    let trashed = site
        .owner_calls("comment_create", json!({ "key": "DEN-1", "body": "Trashed" }))
        .await;
    site.owner_calls("comment_delete", json!({ "comment_id": comment_id(&trashed) }))
        .await;

    let mut sizes = vec![];
    let mut cursor = Value::Null;
    loop {
        let page = site
            .owner_calls("comment_list", json!({ "key": "DEN-1", "cursor": cursor }))
            .await;
        sizes.push(structured(&page)["comments"].as_array().expect("comments").len());
        cursor = structured(&page)["next_cursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    let only = site
        .owner_calls("comment_list", json!({ "key": "DEN-1", "trashed": "only" }))
        .await;

    assert_eq!(sizes, [50, 50, 20]);
    assert_eq!(structured(&only)["comments"][0]["body"], "Trashed");
    assert_eq!(structured(&only)["comments"].as_array().expect("comments").len(), 1);
}

// GIVEN an issue comment by the owner and a 100000 character limit
// WHEN the owner and then a member call comment_update, and the owner sends 100001 characters
// THEN the owner changes the body, the member is refused and the long body fails
#[laravel::test]
async fn only_the_author_edits_a_comment(app: Application) {
    let site = a_site(app).await;
    let created = site
        .owner_calls("comment_create", json!({ "key": "DEN-1", "body": "Before" }))
        .await;
    let id = comment_id(&created);

    let by_member = site
        .member_calls("comment_update", json!({ "comment_id": id, "body": "Hijack" }))
        .await;
    let too_long = site
        .owner_calls(
            "comment_update",
            json!({ "comment_id": id, "body": "x".repeat(100_001) }),
        )
        .await;
    let by_author = site
        .owner_calls("comment_update", json!({ "comment_id": id, "body": "After" }))
        .await;

    assert_eq!(failure_text(&by_member), "Only the author can edit this comment.");
    assert!(failure_text(&too_long).starts_with("body:"));
    assert_eq!(structured(&by_author)["comment"]["body"], "After");
}

// GIVEN a comment with a reply on DEN-1
// WHEN the comment is deleted and then restored
// THEN comment_list and issue_get hide both and then show both again
#[laravel::test]
async fn deleting_a_comment_hides_its_replies_until_it_is_restored(app: Application) {
    let site = a_site(app).await;
    let root = comment_id(
        &site
            .owner_calls("comment_create", json!({ "key": "DEN-1", "body": "Root" }))
            .await,
    );
    site.owner_calls(
        "comment_create",
        json!({ "key": "DEN-1", "body": "Reply", "parent_comment_id": root }),
    )
    .await;

    let deleted = site.owner_calls("comment_delete", json!({ "comment_id": root })).await;
    let hidden = site.owner_calls("comment_list", json!({ "key": "DEN-1" })).await;
    let issue = site.owner_calls("issue_get", json!({ "key": "DEN-1" })).await;
    site.owner_calls("comment_restore", json!({ "comment_id": root })).await;
    let shown = site.owner_calls("comment_list", json!({ "key": "DEN-1" })).await;
    let issue_again = site.owner_calls("issue_get", json!({ "key": "DEN-1" })).await;

    assert_eq!(structured(&deleted)["deleted"], root.as_str());
    assert!(structured(&hidden)["comments"].as_array().expect("comments").is_empty());
    assert!(structured(&issue)["comments"].as_array().expect("comments").is_empty());
    assert_eq!(structured(&shown)["comments"].as_array().expect("comments").len(), 2);
    assert_eq!(
        structured(&issue_again)["comments"].as_array().expect("comments").len(),
        2
    );
}

// GIVEN a member's issue comment with a reply and a member's epic comment, all trashed by the owner
// WHEN the member tries to restore them, and then the owner does
// THEN the member is refused and nothing returns, and the owner's restore brings everything back
#[laravel::test]
async fn only_a_manager_restores_what_a_manager_trashed(app: Application) {
    let site = a_site(app).await;
    let root = comment_id(
        &site
            .member_calls("comment_create", json!({ "key": "DEN-1", "body": "Root" }))
            .await,
    );
    site.member_calls(
        "comment_create",
        json!({ "key": "DEN-1", "body": "Reply", "parent_comment_id": root }),
    )
    .await;
    let on_epic = comment_id(
        &site
            .member_calls("comment_create", json!({ "epic_id": site.epic_id, "body": "Epic" }))
            .await,
    );
    site.owner_calls("comment_delete", json!({ "comment_id": root })).await;
    site.owner_calls("comment_delete", json!({ "comment_id": on_epic }))
        .await;

    let refused_issue = site
        .member_calls("comment_restore", json!({ "comment_id": root }))
        .await;
    let refused_epic = site
        .member_calls("comment_restore", json!({ "comment_id": on_epic }))
        .await;
    let hidden = site.owner_calls("comment_list", json!({ "key": "DEN-1" })).await;
    site.owner_calls("comment_restore", json!({ "comment_id": root })).await;
    site.owner_calls("comment_restore", json!({ "comment_id": on_epic }))
        .await;
    let shown = site.owner_calls("comment_list", json!({ "key": "DEN-1" })).await;

    assert_eq!(failure_text(&refused_issue), "Forbidden.");
    assert_eq!(failure_text(&refused_epic), "Forbidden.");
    assert!(structured(&hidden)["comments"].as_array().expect("comments").is_empty());
    assert_eq!(structured(&shown)["comments"].as_array().expect("comments").len(), 2);
}

// GIVEN a comment by the owner on an epic
// WHEN a member without the manage role deletes it, and the owner deletes a member's comment
// THEN the member is refused and the owner may delete
#[laravel::test]
async fn deleting_a_comment_needs_the_author_or_a_manager(app: Application) {
    let site = a_site(app).await;
    let owned = comment_id(
        &site
            .owner_calls("comment_create", json!({ "epic_id": site.epic_id, "body": "Mine" }))
            .await,
    );
    let theirs = comment_id(
        &site
            .member_calls("comment_create", json!({ "epic_id": site.epic_id, "body": "Theirs" }))
            .await,
    );

    let refused = site
        .member_calls("comment_delete", json!({ "comment_id": owned }))
        .await;
    let allowed = site
        .owner_calls("comment_delete", json!({ "comment_id": theirs }))
        .await;
    let outside = tool(
        &site.app,
        &site.outsider,
        "comment_delete",
        json!({ "comment_id": owned }),
    )
    .await;

    assert_eq!(failure_text(&refused), "Forbidden.");
    assert_eq!(structured(&allowed)["deleted"], theirs.as_str());
    assert_eq!(failure_text(&outside), "Not found.");
}
