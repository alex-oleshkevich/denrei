use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use http::{a_project, an_api_key, an_issue, issue_url};
use laravel::db;
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::{Value, json};

const CRITERIA_PER_ISSUE: usize = 50;

async fn criteria_of(app: &Application, token: &str, key: &str) -> Vec<Value> {
    let issue = tool(app, token, "issue_get", json!({ "key": key })).await;

    issue["structuredContent"]["criteria"]["criteria"]
        .as_array()
        .expect("a list")
        .clone()
}

fn texts(criteria: &[Value]) -> Vec<&str> {
    criteria
        .iter()
        .map(|criterion| criterion["text"].as_str().expect("a text"))
        .collect()
}

fn id_of(criterion: &Value) -> &str {
    criterion["criterion_id"].as_str().expect("an id")
}

async fn a_comment(app: &Application, token: &str, key: &str, parent_comment_id: Option<&str>) -> String {
    let created = tool(
        app,
        token,
        "comment_create",
        json!({ "key": key, "body": "Ran it", "parent_comment_id": parent_comment_id }),
    )
    .await;

    created["structuredContent"]["comment"]["comment_id"]
        .as_str()
        .expect("an id")
        .to_owned()
}

// AC-20
// GIVEN a write key
// WHEN I call issue_create {project: "DEN", title: "T", type: "task", criteria: ["A", " B "]}, then issue_get
// THEN criteria.criteria = [{text: "A", status: "open"}, {text: "B", status: "open"}] in order
#[laravel::test]
async fn issue_create_takes_criteria(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    a_project(&app, "acme", &owner, "DEN").await;
    let token = an_api_key(&app, &owner, "write").await;

    tool(
        &app,
        &token,
        "issue_create",
        json!({ "project": "DEN", "title": "T", "type": "task", "criteria": ["A", " B "] }),
    )
    .await;

    let criteria = criteria_of(&app, &token, "DEN-1").await;
    assert_eq!(texts(&criteria), ["A", "B"]);
    assert!(criteria.iter().all(|criterion| criterion["status"] == "open"));
}

// AC-22
// GIVEN criteria A and B
// WHEN I call criteria_update {key, mark: [{criterion_id: A, status: "passed"}, {criterion_id: B, status: "failed"}]}
// THEN the reply has A passed and B failed, and the issue activity has two criterion.marked
#[laravel::test]
async fn criteria_are_marked(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["A", "B"] }),
    )
    .await;
    let before = criteria_of(&app, &token, "DEN-1").await;

    let marked = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [
            { "criterion_id": id_of(&before[0]), "status": "passed" },
            { "criterion_id": id_of(&before[1]), "status": "failed" },
        ] }),
    )
    .await;

    let criteria = &marked["structuredContent"]["criteria"]["criteria"];
    assert_eq!(criteria[0]["status"], "passed");
    assert_eq!(criteria[1]["status"], "failed");
    let feed: Value = app
        .get(format!("{}/activity", issue_url("acme", &project, &issue)))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();
    let marks = feed
        .as_array()
        .expect("a feed")
        .iter()
        .filter(|row| row["kind"] == "criterion.marked")
        .count();
    assert_eq!(marks, 2);
}

// AC-25
// GIVEN an issue with criteria A
// WHEN I call criteria_update {add: ["D"], mark: [{criterion_id: <random uuid>, status: "passed"}]}
// THEN "Not found." and issue_get shows no "D"
#[laravel::test]
async fn an_unknown_criterion_rolls_back_the_whole_call(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;

    let refused = tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["D"], "mark": [
            { "criterion_id": "00000000-0000-0000-0000-000000000001", "status": "passed" },
        ] }),
    )
    .await;

    assert_eq!(failure_text(&refused), "Not found.");
    assert_eq!(texts(&criteria_of(&app, &token, "DEN-1").await), ["A"]);
}

// AC-26
// GIVEN an issue with 50 criteria, and a read key
// WHEN a write key calls criteria_update {add: ["E"]}, and the read key lists tools and calls criteria_update
// THEN "text: This issue has too many acceptance criteria."; the read key's list lacks criteria_update and the call is "This key is read-only."
#[laravel::test]
async fn criteria_are_capped_and_a_read_key_cannot_write(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let read_token = an_api_key(&app, &owner, "read").await;
    let full: Vec<String> = (0..CRITERIA_PER_ISSUE).map(|number| format!("C{number}")).collect();
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": full })).await;

    let capped = tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["E"] })).await;
    let listed = rpc(&app, &read_token, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = tool(
        &app,
        &read_token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["E"] }),
    )
    .await;

    assert_eq!(
        failure_text(&capped),
        "text: This issue has too many acceptance criteria."
    );
    assert_eq!(criteria_of(&app, &token, "DEN-1").await.len(), CRITERIA_PER_ISSUE);
    assert!(!tool_names(&listed).contains(&"criteria_update"));
    assert_eq!(failure_text(&refused), "This key is read-only.");
}

// An agent cannot hand an issue over while a criterion is not passed.
// GIVEN issue "First" with one passed, one failed and three open criteria
// WHEN I call issue_update {status: "In Review" or "Done", title: "Renamed"}
// THEN the call fails, naming three criteria cut at 80 characters and the number left
// AND the title, the status and the activity stay as they were
// AND once all are passed the same call works
#[laravel::test]
async fn a_move_to_review_or_done_needs_passed_criteria(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let long = "x".repeat(81);
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "add": ["A", "B", long, "D", "E"] }),
    )
    .await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let mark = |status: &str| {
        let marks: Vec<Value> = criteria
            .iter()
            .map(|criterion| json!({ "criterion_id": id_of(criterion), "status": status }))
            .collect();
        json!({ "key": "DEN-1", "mark": marks })
    };
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [
            { "criterion_id": id_of(&criteria[0]), "status": "passed" },
            { "criterion_id": id_of(&criteria[1]), "status": "failed" },
        ] }),
    )
    .await;
    let activity = format!("{}/activity", issue_url("acme", &project, &issue));
    let before: Value = app.get(&activity).acting_as(&owner).await.assert_ok().json();

    for status in ["In Review", "Done"] {
        let refused = tool(
            &app,
            &token,
            "issue_update",
            json!({ "key": "DEN-1", "status": status, "title": "Renamed" }),
        )
        .await;

        assert_eq!(
            failure_text(&refused),
            format!(
                "status: Criteria not passed: \"B\", \"{}…\", \"D\" and 1 more. \
                 Check each one, then mark it with criteria_update.",
                "x".repeat(80)
            )
        );
    }

    let kept = tool(&app, &token, "issue_get", json!({ "key": "DEN-1" })).await;
    assert_eq!(kept["structuredContent"]["issue"]["title"], "First");
    assert_eq!(kept["structuredContent"]["issue"]["status"], "Backlog");
    let after: Value = app.get(&activity).acting_as(&owner).await.assert_ok().json();
    assert_eq!(after, before);

    tool(&app, &token, "criteria_update", mark("passed")).await;
    let moved = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "status": "Done" }),
    )
    .await;

    assert_eq!(moved["structuredContent"]["issue"]["status"], "Done");
}

// A project can turn the rule off.
// GIVEN an issue with an open criterion in a project with "require_passed_criteria" off
// WHEN I call issue_update {status: "Done"}
// THEN it moves
#[laravel::test]
async fn a_switched_off_project_moves_with_open_criteria(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    assert_eq!(criteria_of(&app, &token, "DEN-1").await.len(), 1);

    app.patch(format!(
        "/api/workspaces/acme/projects/{}",
        project["project_id"].as_str().expect("a project id")
    ))
    .json(json!({ "require_passed_criteria": false }))
    .acting_as(&owner)
    .await
    .assert_ok()
    .assert_json(json!({ "require_passed_criteria": false }));
    let moved = tool(
        &app,
        &token,
        "issue_update",
        json!({ "key": "DEN-1", "status": "Done" }),
    )
    .await;

    assert_eq!(moved["structuredContent"]["issue"]["status"], "Done");
}

// The evidence comment is stored with a passed criterion, replaced, and dropped when it leaves passed.
// GIVEN criterion A of DEN-1, and a comment and a reply on DEN-1
// WHEN it is marked passed with the comment, then with the reply, then passed again with none, then failed
// THEN the replies show the comment, the reply, the reply and none
// AND each change records one criterion.marked that holds evidence_comment_id only when it is set
#[laravel::test]
async fn evidence_is_stored_replaced_and_cleared(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let id = id_of(&criteria[0]);
    let comment = a_comment(&app, &token, "DEN-1", None).await;
    let reply = a_comment(&app, &token, "DEN-1", Some(&comment)).await;
    let calls = [
        ("passed", Some(&comment), Some(&comment)),
        ("passed", Some(&reply), Some(&reply)),
        ("passed", None, Some(&reply)),
        ("failed", None, None),
    ];

    for (status, sent, shown) in calls {
        let mark = json!({ "criterion_id": id, "status": status, "evidence_comment_id": sent });
        let marked = tool(
            &app,
            &token,
            "criteria_update",
            json!({ "key": "DEN-1", "mark": [mark] }),
        )
        .await;

        let criterion = &marked["structuredContent"]["criteria"]["criteria"][0];
        assert_eq!(criterion["evidence_comment_id"], json!(shown));
    }

    let data = db::query!("SELECT jsonb_agg(data ORDER BY created_at) FROM activity WHERE kind = 'criterion.marked'")
        .scalar::<Value>()
        .await
        .expect("the activity");
    let marked = |from: &str, to: &str| json!({ "criterion_id": id, "text": "A", "from": from, "to": to });
    let mut first = marked("open", "passed");
    first["evidence_comment_id"] = json!(comment);
    let mut second = marked("passed", "passed");
    second["evidence_comment_id"] = json!(reply);
    assert_eq!(data, Some(json!([first, second, marked("passed", "failed")])));
}

// Trashed evidence is hidden until the comment is restored.
// GIVEN criterion A of DEN-1 passed with a reply to a comment
// WHEN the comment, and so the reply, is moved to the trash and then restored
// THEN A shows no evidence_comment_id while in the trash, and the reply again after it
// AND A stays passed
#[laravel::test]
async fn trashed_evidence_is_hidden_until_it_is_restored(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let comment = a_comment(&app, &token, "DEN-1", None).await;
    let reply = a_comment(&app, &token, "DEN-1", Some(&comment)).await;
    let mark = json!({ "criterion_id": id_of(&criteria[0]), "status": "passed", "evidence_comment_id": reply });
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [mark] }),
    )
    .await;

    for (name, shown) in [("comment_delete", None), ("comment_restore", Some(&reply))] {
        tool(&app, &token, name, json!({ "comment_id": comment })).await;

        let criteria = criteria_of(&app, &token, "DEN-1").await;
        assert_eq!(criteria[0]["evidence_comment_id"], json!(shown));
        assert_eq!(criteria[0]["status"], "passed");
    }
}

// Evidence must be a live comment of the same issue, on a passed criterion.
// GIVEN open criterion A of DEN-1, a comment on DEN-2, and a live and a trashed comment on DEN-1
// WHEN A is marked passed with the DEN-2 or the trashed comment, or failed with the live one
// THEN each call is refused and A stays open with no activity
#[laravel::test]
async fn unfit_evidence_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    an_issue(&app, "acme", &project, &owner, "First").await;
    an_issue(&app, "acme", &project, &owner, "Second").await;
    let token = an_api_key(&app, &owner, "write").await;
    let live = a_comment(&app, &token, "DEN-1", None).await;
    let trashed = a_comment(&app, &token, "DEN-1", None).await;
    let foreign = a_comment(&app, &token, "DEN-2", None).await;
    tool(&app, &token, "comment_delete", json!({ "comment_id": trashed })).await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let id = id_of(&criteria[0]);
    let not_this_issue = "evidence_comment_id: Choose a comment of this issue.";
    let cases = [
        ("passed", foreign, not_this_issue),
        ("passed", trashed, not_this_issue),
        ("failed", live, "status: Only a passed criterion takes evidence."),
    ];

    for (status, comment, refusal) in cases {
        let mark = json!({ "criterion_id": id, "status": status, "evidence_comment_id": comment });
        let refused = tool(
            &app,
            &token,
            "criteria_update",
            json!({ "key": "DEN-1", "mark": [mark] }),
        )
        .await;

        assert_eq!(failure_text(&refused), refusal);
    }

    assert_eq!(criteria_of(&app, &token, "DEN-1").await, criteria);
    let marks = db::query!("SELECT count(*) FROM activity WHERE kind = 'criterion.marked'")
        .scalar::<i64>()
        .await
        .expect("a count");
    assert_eq!(marks, Some(0));
}
