use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::User;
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

async fn a_reference(app: &Application, user: &User, project: &Value, issue: &Value) -> String {
    let reference: Value = app
        .post(format!("{}/references", issue_url("acme", project, issue)))
        .json(json!({ "url": "https://example.com/report", "name": "Report" }))
        .acting_as(user)
        .await
        .assert_created()
        .json();

    reference["reference_id"].as_str().expect("an id").to_owned()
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

// Evidence is stored with a passed criterion, replaced as a whole, and dropped when it leaves passed.
// GIVEN criterion A of DEN-1 and a link reference on DEN-1
// WHEN it is marked passed with a link and a note, then with that reference, then with only a note, then failed
// THEN each reply holds only the newest evidence, and none after failed
// AND each call records one criterion.marked whose data has only the evidence keys that are set
// AND when the reference is removed from the issue, only the note stays
#[laravel::test]
async fn evidence_is_stored_replaced_and_cleared(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let token = an_api_key(&app, &owner, "write").await;
    let reference = a_reference(&app, &owner, &project, &issue).await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let id = id_of(&criteria[0]);
    let link = "https://ci.example.com/run/1";
    let calls = [
        ("passed", json!({ "evidence_url": link, "evidence_note": " Ran it " })),
        ("passed", json!({ "evidence_reference_id": reference })),
        ("passed", json!({ "evidence_note": "Seen" })),
        ("failed", json!({})),
    ];
    let expected = [
        json!({ "evidence_url": link, "evidence_reference_id": null, "evidence_note": "Ran it" }),
        json!({ "evidence_url": null, "evidence_reference_id": reference, "evidence_note": null }),
        json!({ "evidence_url": null, "evidence_reference_id": null, "evidence_note": "Seen" }),
        json!({ "evidence_url": null, "evidence_reference_id": null, "evidence_note": null }),
    ];

    for ((status, mut mark), expected) in calls.into_iter().zip(expected) {
        mark["criterion_id"] = json!(id);
        mark["status"] = json!(status);
        let marked = tool(
            &app,
            &token,
            "criteria_update",
            json!({ "key": "DEN-1", "mark": [mark] }),
        )
        .await;

        let criterion = &marked["structuredContent"]["criteria"]["criteria"][0];
        for field in ["evidence_url", "evidence_reference_id", "evidence_note"] {
            assert_eq!(criterion[field], expected[field], "{field}");
        }
    }

    let data = db::query!("SELECT jsonb_agg(data ORDER BY created_at) FROM activity WHERE kind = 'criterion.marked'")
        .scalar::<Value>()
        .await
        .expect("the activity");
    let marked = |from: &str, to: &str| json!({ "criterion_id": id, "text": "A", "from": from, "to": to });
    let mut first = marked("open", "passed");
    first["evidence_url"] = json!(link);
    first["evidence_note"] = json!("Ran it");
    let mut second = marked("passed", "passed");
    second["evidence_reference_id"] = json!(reference);
    let mut third = marked("passed", "passed");
    third["evidence_note"] = json!("Seen");
    assert_eq!(data, Some(json!([first, second, third, marked("passed", "failed")])));

    let mark =
        json!({ "criterion_id": id, "status": "passed", "evidence_reference_id": reference, "evidence_note": "Seen" });
    tool(
        &app,
        &token,
        "criteria_update",
        json!({ "key": "DEN-1", "mark": [mark] }),
    )
    .await;
    app.delete(format!(
        "{}/references/{reference}",
        issue_url("acme", &project, &issue)
    ))
    .acting_as(&owner)
    .await
    .assert_no_content();
    let left = criteria_of(&app, &token, "DEN-1").await;
    assert_eq!(left[0]["evidence_note"], "Seen");
    assert!(left[0]["evidence_reference_id"].is_null());
}

// Evidence must belong to a passed criterion and point at this issue or a safe link.
// GIVEN open criterion A of DEN-1 and a link reference on DEN-2
// WHEN A is marked with that reference, a javascript: link, a link and a reference, or evidence on failed
// THEN each call is refused and A stays open with no activity
#[laravel::test]
async fn unfit_evidence_is_refused(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "DEN").await;
    let issue = an_issue(&app, "acme", &project, &owner, "First").await;
    let other = an_issue(&app, "acme", &project, &owner, "Second").await;
    let token = an_api_key(&app, &owner, "write").await;
    let own = a_reference(&app, &owner, &project, &issue).await;
    let foreign = a_reference(&app, &owner, &project, &other).await;
    tool(&app, &token, "criteria_update", json!({ "key": "DEN-1", "add": ["A"] })).await;
    let criteria = criteria_of(&app, &token, "DEN-1").await;
    let id = id_of(&criteria[0]);
    let link = "https://ci.example.com/run/1";
    let cases = [
        (
            "passed",
            json!({ "evidence_reference_id": foreign }),
            "evidence_reference_id:",
        ),
        (
            "passed",
            json!({ "evidence_url": "javascript:alert(1)" }),
            "evidence_url:",
        ),
        (
            "passed",
            json!({ "evidence_url": link, "evidence_reference_id": own }),
            "evidence_url:",
        ),
        ("failed", json!({ "evidence_note": "Seen" }), "status:"),
    ];

    for (status, mut mark, field) in cases {
        mark["criterion_id"] = json!(id);
        mark["status"] = json!(status);
        let refused = tool(
            &app,
            &token,
            "criteria_update",
            json!({ "key": "DEN-1", "mark": [mark] }),
        )
        .await;

        assert!(failure_text(&refused).starts_with(field), "{}", failure_text(&refused));
    }

    assert_eq!(criteria_of(&app, &token, "DEN-1").await, criteria);
    let marks = db::query!("SELECT count(*) FROM activity WHERE kind = 'criterion.marked'")
        .scalar::<i64>()
        .await
        .expect("a count");
    assert_eq!(marks, Some(0));
}
