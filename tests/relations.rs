#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_project, a_workspace_with_member, an_issue, issue_url, issues_url, statuses_url};
use laravel::db;
use laravel::str::Uuid;
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join_disabled, last_sync_id};
use serde_json::{Value, json};

fn relations_url(project: &Value, issue: &Value) -> String {
    format!("{}/relations", issue_url("acme", project, issue))
}

async fn relate(app: &Application, url: &str, user: &User, kind: &str, other: &Value) -> TestResponse {
    app.put(format!("{url}/{kind}/{}", other["issue_id"].as_str().expect("an id")))
        .json(json!({}))
        .acting_as(user)
        .await
}

async fn unrelate(app: &Application, url: &str, user: &User, kind: &str, other: &Value) -> TestResponse {
    app.delete(format!("{url}/{kind}/{}", other["issue_id"].as_str().expect("an id")))
        .acting_as(user)
        .await
}

async fn relations_of(app: &Application, url: &str, user: &User) -> Vec<Value> {
    let view: Value = app.get(url).acting_as(user).await.assert_ok().json();
    view["relations"].as_array().expect("a list").clone()
}

async fn relation_rows(kind: &str) -> i64 {
    db::query!("SELECT count(*) FROM issue_relations WHERE kind = {kind}")
        .scalar::<i64>()
        .await
        .expect("a count")
        .unwrap_or(0)
}

async fn activity_of(app: &Application, project: &Value, issue: &Value, user: &User) -> Vec<Value> {
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", project, issue)))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    feed.as_array().expect("a feed").clone()
}

// GIVEN issue A in project PAY and issue B in project WEB
// WHEN A is made blocked_by B
// THEN the stored row is (B, A, blocks)
// AND A's list shows B as blocked_by with its key and title, and B's list shows A as blocks
#[laravel::test]
async fn blocked_by_is_stored_swapped_and_listed_on_both_sides(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let b = an_issue(&app, "acme", &web, &member, "B").await;

    relate(&app, &relations_url(&pay, &a), &member, "blocked_by", &b)
        .await
        .assert_ok();

    let (b_id, a_id) = (
        b["issue_id"].as_str().expect("an id").parse::<Uuid>().expect("a uuid"),
        a["issue_id"].as_str().expect("an id").parse::<Uuid>().expect("a uuid"),
    );
    let stored = db::query!(
        "SELECT count(*) FROM issue_relations WHERE issue_id = {b_id} AND related_issue_id = {a_id} AND kind = 'blocks'"
    )
    .scalar::<i64>()
    .await
    .expect("a count");
    assert_eq!(stored, Some(1));
    let of_a = relations_of(&app, &relations_url(&pay, &a), &member).await;
    assert_eq!(of_a.len(), 1);
    assert_eq!(of_a[0]["kind"], "blocked_by");
    assert_eq!(of_a[0]["issue"]["issue_id"], b["issue_id"]);
    assert_eq!(of_a[0]["issue"]["key"], "WEB-1");
    assert_eq!(of_a[0]["issue"]["title"], "B");
    let of_b = relations_of(&app, &relations_url(&web, &b), &member).await;
    assert_eq!(of_b[0]["kind"], "blocks");
    assert_eq!(of_b[0]["issue"]["issue_id"], a["issue_id"]);
}

// GIVEN A blocks B
// WHEN B blocks A is added
// THEN the reply is 422 on other_issue_id and one row remains
// AND GIVEN related A-B WHEN B-A is added THEN there is one related row and last_sync_id does not move
#[laravel::test]
async fn the_inverse_block_is_refused_and_related_is_idempotent(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let b = an_issue(&app, "acme", &pay, &member, "B").await;
    relate(&app, &relations_url(&pay, &a), &member, "blocks", &b)
        .await
        .assert_ok();

    relate(&app, &relations_url(&pay, &b), &member, "blocks", &a)
        .await
        .assert_unprocessable()
        .assert_invalid(&["other_issue_id"]);
    assert_eq!(relation_rows("blocks").await, 1);

    relate(&app, &relations_url(&pay, &a), &member, "related", &b)
        .await
        .assert_ok();
    let before = last_sync_id(&workspace).await;
    relate(&app, &relations_url(&pay, &b), &member, "related", &a)
        .await
        .assert_ok();

    assert_eq!(relation_rows("related").await, 1);
    assert_eq!(last_sync_id(&workspace).await, before);
}

// GIVEN issues A, B and C
// WHEN A is made a duplicate of B
// THEN A's status is the project's Duplicate status in the reply of the list and on the issue
// AND both issues carry relation.added activity and A carries an issue.changed on status_id
// AND making A a duplicate of C is 422 on other_issue_id
#[laravel::test]
async fn a_duplicate_takes_the_duplicate_status_and_allows_one_target(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let b = an_issue(&app, "acme", &pay, &member, "B").await;
    let c = an_issue(&app, "acme", &pay, &member, "C").await;
    let statuses: Value = app
        .get(statuses_url("acme", &pay))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let duplicate = statuses
        .as_array()
        .expect("statuses")
        .iter()
        .find(|status| status["category"] == "duplicate")
        .expect("a duplicate status");

    relate(&app, &relations_url(&pay, &a), &member, "duplicate_of", &b)
        .await
        .assert_ok();

    let of_a = relations_of(&app, &relations_url(&pay, &a), &member).await;
    assert_eq!(of_a[0]["kind"], "duplicate_of");
    assert_eq!(
        relations_of(&app, &relations_url(&pay, &b), &member).await[0]["kind"],
        "duplicates"
    );
    let listed: Value = app
        .get(issues_url("acme", &pay))
        .acting_as(&member)
        .await
        .assert_ok()
        .json();
    let issue = listed
        .as_array()
        .expect("a list")
        .iter()
        .find(|row| row["issue_id"] == a["issue_id"])
        .expect("issue A");
    assert_eq!(issue["status_id"], duplicate["status_id"]);
    let a_activity = activity_of(&app, &pay, &a, &member).await;
    let changed = a_activity
        .iter()
        .find(|row| row["kind"] == "issue.changed")
        .expect("a status change");
    assert_eq!(changed["data"]["field"], "status_id");
    assert_eq!(changed["data"]["to"], duplicate["status_id"]);
    let added = a_activity
        .iter()
        .find(|row| row["kind"] == "relation.added")
        .expect("added");
    assert_eq!(
        added["data"],
        json!({ "kind": "duplicate_of", "issue_id": b["issue_id"] })
    );
    let b_activity = activity_of(&app, &pay, &b, &member).await;
    let added = b_activity
        .iter()
        .find(|row| row["kind"] == "relation.added")
        .expect("added");
    assert_eq!(
        added["data"],
        json!({ "kind": "duplicates", "issue_id": a["issue_id"] })
    );

    relate(&app, &relations_url(&pay, &a), &member, "duplicate_of", &c)
        .await
        .assert_unprocessable()
        .assert_invalid(&["other_issue_id"]);
    assert_eq!(relation_rows("duplicate").await, 1);
}

// GIVEN issue A, an issue in workspace globex and a trashed issue
// WHEN A is related to each of them and to itself
// THEN every reply is 422 on other_issue_id and nothing is written
#[laravel::test]
async fn foreign_trashed_and_self_targets_are_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let trashed = an_issue(&app, "acme", &pay, &member, "Gone").await;
    app.delete(issue_url("acme", &pay, &trashed))
        .acting_as(&member)
        .await
        .assert_ok();
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let globex = app
        .post("/api/workspaces/globex/projects")
        .json(json!({ "name": "Other", "key": "OTH", "hue": "blue" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    let foreign = app
        .post(format!(
            "/api/workspaces/globex/projects/{}/issues",
            globex["project_id"].as_str().expect("an id")
        ))
        .json(json!({ "title": "Foreign", "type": "task" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();

    for target in [&foreign, &trashed, &a] {
        relate(&app, &relations_url(&pay, &a), &member, "related", target)
            .await
            .assert_unprocessable()
            .assert_invalid(&["other_issue_id"]);
    }

    app.assert_database_count("issue_relations", 0).await;
}

// GIVEN issues A and B in workspace acme
// WHEN a stranger and a disabled member list, add and delete relations
// THEN every reply is 404 and nothing is written
#[laravel::test]
async fn strangers_and_disabled_members_get_404(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let b = an_issue(&app, "acme", &pay, &member, "B").await;
    let url = relations_url(&pay, &a);
    let stranger = a_user("stranger@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    join_disabled(&workspace, &disabled).await;

    for user in [&stranger, &disabled] {
        app.get(&url).acting_as(user).await.assert_not_found();
        relate(&app, &url, user, "related", &b).await.assert_not_found();
        unrelate(&app, &url, user, "related", &b).await.assert_not_found();
    }

    app.assert_database_count("issue_relations", 0).await;
}

async fn a_foreign_issue(app: &Application, title: &str) -> User {
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let globex = app
        .post("/api/workspaces/globex/projects")
        .json(json!({ "name": "Other", "key": "OTH", "hue": "blue" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    app.post(issues_url("globex", &globex))
        .json(json!({ "title": title, "type": "task" }))
        .acting_as(&outsider)
        .await
        .assert_created();

    outsider
}

// GIVEN issues in two projects of one workspace, a trashed issue, and an issue in another workspace
// WHEN a member searches the workspace by title and by key, with the search characters % and _, and with a 300-character query
// THEN matches come from every project, trashed and foreign issues never do, % and _ match only literally,
// AND a long query is capped instead of failing and a non-member gets 404
#[laravel::test]
async fn the_workspace_issue_search_is_scoped_literal_and_capped(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let web = a_project(&app, "acme", &member, "WEB").await;
    an_issue(&app, "acme", &pay, &member, "Refund flow").await;
    an_issue(&app, "acme", &web, &member, "Refund page").await;
    an_issue(&app, "acme", &web, &member, "100% done_ok").await;
    let trashed = an_issue(&app, "acme", &pay, &member, "Refund gone").await;
    app.delete(issue_url("acme", &pay, &trashed))
        .acting_as(&member)
        .await
        .assert_ok();
    let outsider = a_foreign_issue(&app, "Refund foreign").await;
    let search = async |query: &str| -> Vec<String> {
        let found: Value = app
            .get(format!("/api/workspaces/acme/issues?q={query}"))
            .acting_as(&member)
            .await
            .assert_ok()
            .json();
        found
            .as_array()
            .expect("a list")
            .iter()
            .map(|issue| issue["title"].as_str().expect("a title").to_owned())
            .collect()
    };

    let mut refunds = search("refund").await;
    refunds.sort();
    assert_eq!(refunds, ["Refund flow", "Refund page"]);
    assert_eq!(search("web-1").await, ["Refund page"]);
    assert_eq!(search("%25").await, ["100% done_ok"]);
    assert_eq!(search("_").await, ["100% done_ok"]);
    assert!(search("%25%25").await.is_empty());
    assert!(search(&"a".repeat(300)).await.is_empty());

    app.get("/api/workspaces/acme/issues?q=refund")
        .acting_as(&outsider)
        .await
        .assert_not_found();
}

// GIVEN A blocks B, B blocks C, and A duplicate_of B
// WHEN C blocks A is added, and B duplicate_of A is added
// THEN both are 422 on other_issue_id
#[laravel::test]
async fn transitive_block_cycles_and_mutual_duplicates_are_refused(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let a = an_issue(&app, "acme", &pay, &member, "A").await;
    let b = an_issue(&app, "acme", &pay, &member, "B").await;
    let c = an_issue(&app, "acme", &pay, &member, "C").await;
    relate(&app, &relations_url(&pay, &a), &member, "blocks", &b)
        .await
        .assert_ok();
    relate(&app, &relations_url(&pay, &b), &member, "blocks", &c)
        .await
        .assert_ok();
    relate(&app, &relations_url(&pay, &a), &member, "duplicate_of", &b)
        .await
        .assert_ok();

    relate(&app, &relations_url(&pay, &c), &member, "blocks", &a)
        .await
        .assert_unprocessable()
        .assert_invalid(&["other_issue_id"]);
    relate(&app, &relations_url(&pay, &b), &member, "duplicate_of", &a)
        .await
        .assert_unprocessable()
        .assert_invalid(&["other_issue_id"]);
}
