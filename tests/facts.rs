#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use app::models::User;
use http::{a_comment, a_project, a_workspace_with_member, an_api_key, an_issue};
use laravel::db;
use laravel::str::uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, last_sync_id};
use serde_json::{Value, json};

const TEXT_LIMIT: usize = 2000;

fn facts_url(slug: &str, project: &Value) -> String {
    format!(
        "/api/workspaces/{slug}/projects/{}/facts",
        project["project_id"].as_str().expect("a project id")
    )
}

fn fact_url(slug: &str, project: &Value, fact: &Value) -> String {
    format!(
        "{}/{}",
        facts_url(slug, project),
        fact["fact_id"].as_str().expect("a fact id")
    )
}

async fn a_fact(app: &Application, user: &User, project: &Value, body: Value) -> Value {
    app.post(facts_url("acme", project))
        .json(body)
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn the_facts(app: &Application, user: &User, project: &Value) -> Value {
    app.get(facts_url("acme", project))
        .acting_as(user)
        .await
        .assert_ok()
        .json()
}

// AC-11
// GIVEN project MOB with an issue MOB-1 and a member Jonas
// WHEN Jonas posts a decision, pinned, whose source is MOB-1
// THEN the reply is 201 with the fact, its author Jonas, its source issue key and title, and no replacement
// AND the row is stored, the list returns it and the workspace sync id moves by one
#[laravel::test]
async fn a_member_records_a_fact_with_a_source(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let issue = an_issue(&app, "acme", &project, &member, "Sync offline").await;
    let before = last_sync_id(&workspace).await;

    let fact = a_fact(
        &app,
        &member,
        &project,
        json!({
            "kind": "decision",
            "text": "Use SQLite on device",
            "is_pinned": true,
            "source_issue_id": issue["issue_id"]
        }),
    )
    .await;

    assert_eq!(fact["project_id"], project["project_id"]);
    assert_eq!(fact["kind"], "decision");
    assert_eq!(fact["text"], "Use SQLite on device");
    assert_eq!(fact["is_pinned"], true);
    assert_eq!(fact["author"]["user_id"], member.id.to_string());
    assert_eq!(fact["superseded_by"], Value::Null);
    assert_eq!(
        fact["source"],
        json!({ "kind": "issue", "issue_id": issue["issue_id"], "key": "MOB-1", "title": "Sync offline" })
    );
    app.assert_database_count("facts", 1).await;
    assert_eq!(the_facts(&app, &member, &project).await, json!([fact]));
    assert_eq!(last_sync_id(&workspace).await, before + 1);
}

// AC-11
// GIVEN an issue with a comment, an epic, and an unpinned older fact
// WHEN facts are recorded with the comment and the epic as sources, and one is pinned
// THEN each source shows its own kind
// AND the list puts pinned facts first, then the newest first
#[laravel::test]
async fn facts_list_pinned_first_then_newest_and_show_each_source_kind(app: Application) {
    let (_workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let issue = an_issue(&app, "acme", &project, &member, "Sync offline").await;
    let comment = a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "We agreed" })).await;
    let epic: Value = app
        .post(format!(
            "/api/workspaces/acme/projects/{}/epics",
            project["project_id"].as_str().expect("a project id")
        ))
        .json(json!({ "title": "Offline", "hue": "teal" }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();

    let oldest = a_fact(&app, &member, &project, json!({ "kind": "risk", "text": "Old" })).await;
    let from_comment = a_fact(
        &app,
        &member,
        &project,
        json!({ "kind": "user", "text": "Agreed", "source_comment_id": comment["comment_id"] }),
    )
    .await;
    let pinned = a_fact(
        &app,
        &member,
        &project,
        json!({ "kind": "metric", "text": "Under 2s", "is_pinned": true, "source_epic_id": epic["epic_id"] }),
    )
    .await;

    assert_eq!(
        from_comment["source"],
        json!({ "kind": "comment", "comment_id": comment["comment_id"], "issue_id": issue["issue_id"], "key": "MOB-1" })
    );
    assert_eq!(
        pinned["source"],
        json!({ "kind": "epic", "epic_id": epic["epic_id"], "title": "Offline" })
    );
    assert_eq!(
        the_facts(&app, &member, &project).await,
        json!([pinned, from_comment, oldest])
    );
}

// AC-9
// GIVEN a fact
// WHEN a member records a new fact that supersedes it, then another that supersedes the first again
// THEN the first reply is 201 and the old fact points at the new one, still listed
// AND the second is 422 naming supersedes_fact_id and stores nothing
// AND deleting the replacing fact makes the old one current again
#[laravel::test]
async fn a_fact_is_superseded_once_and_reinstated_when_its_replacement_goes(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let old = a_fact(
        &app,
        &member,
        &project,
        json!({ "kind": "decision", "text": "Use REST" }),
    )
    .await;
    let before = last_sync_id(&workspace).await;

    let new = a_fact(
        &app,
        &member,
        &project,
        json!({ "kind": "decision", "text": "Use GraphQL", "supersedes_fact_id": old["fact_id"] }),
    )
    .await;

    assert_eq!(last_sync_id(&workspace).await, before + 1);
    let listed = the_facts(&app, &member, &project).await;
    let replaced = listed
        .as_array()
        .expect("a list")
        .iter()
        .find(|fact| fact["fact_id"] == old["fact_id"])
        .expect("the old fact stays listed");
    assert_eq!(replaced["superseded_by"], new["fact_id"]);

    app.post(facts_url("acme", &project))
        .json(json!({ "kind": "decision", "text": "Use gRPC", "supersedes_fact_id": old["fact_id"] }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["supersedes_fact_id"]);
    app.assert_database_count("facts", 2).await;

    app.delete(fact_url("acme", &project, &new))
        .acting_as(&member)
        .await
        .assert_no_content();

    let listed = the_facts(&app, &member, &project).await;
    assert_eq!(listed.as_array().expect("a list").len(), 1);
    assert_eq!(listed[0]["fact_id"], old["fact_id"]);
    assert_eq!(listed[0]["superseded_by"], Value::Null);
    assert_eq!(last_sync_id(&workspace).await, before + 2);
}

// AC-11
// GIVEN projects MOB and PAY, an issue, a comment and an epic of PAY, and an issue of workspace B
// WHEN a fact is posted with an empty or whitespace-only text, a 2001-char text, the kind "mood", two sources, or a source or
// a superseded fact from another project or workspace
// THEN each reply is 422 naming its field and no row and no change is recorded
// AND a 2000-char text is accepted
#[laravel::test]
async fn bad_fact_input_stores_nothing(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &payments, &member, "Pay").await;
    let comment = a_comment(&app, "acme", &payments, &issue, &member, json!({ "body": "Pay" })).await;
    let epic: Value = app
        .post(format!(
            "/api/workspaces/acme/projects/{}/epics",
            payments["project_id"].as_str().expect("a project id")
        ))
        .json(json!({ "title": "Pay", "hue": "teal" }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    let payments_fact = a_fact(&app, &member, &payments, json!({ "kind": "risk", "text": "Pay risk" })).await;
    let outsider = a_user("owner-b@example.com").await;
    a_workspace(&outsider, "beta").await;
    let foreign_project: Value = app
        .post("/api/workspaces/beta/projects")
        .json(json!({ "name": "Other", "key": "OTH", "hue": "blue" }))
        .acting_as(&outsider)
        .await
        .assert_created()
        .json();
    let foreign_issue = an_issue(&app, "beta", &foreign_project, &outsider, "Foreign").await;
    let cases = [
        (json!({ "text": "" }), "text"),
        (json!({ "text": "   " }), "text"),
        (json!({ "text": "x".repeat(TEXT_LIMIT + 1) }), "text"),
        (json!({ "kind": "mood" }), "kind"),
        (
            json!({ "source_issue_id": issue["issue_id"], "source_epic_id": epic["epic_id"] }),
            "source",
        ),
        (json!({ "source_issue_id": issue["issue_id"] }), "source_issue_id"),
        (
            json!({ "source_comment_id": comment["comment_id"] }),
            "source_comment_id",
        ),
        (json!({ "source_epic_id": epic["epic_id"] }), "source_epic_id"),
        (
            json!({ "source_issue_id": foreign_issue["issue_id"] }),
            "source_issue_id",
        ),
        (json!({ "source_issue_id": uuid() }), "source_issue_id"),
        (
            json!({ "supersedes_fact_id": payments_fact["fact_id"] }),
            "supersedes_fact_id",
        ),
        (json!({ "supersedes_fact_id": uuid() }), "supersedes_fact_id"),
    ];
    let before = last_sync_id(&workspace).await;

    for (overrides, field) in cases {
        let mut body = json!({ "kind": "decision", "text": "Use REST" });
        body.as_object_mut()
            .expect("a body")
            .extend(overrides.as_object().expect("overrides").clone());

        app.post(facts_url("acme", &mobile))
            .json(body)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    app.assert_database_count("facts", 1).await;
    assert_eq!(last_sync_id(&workspace).await, before);
    a_fact(
        &app,
        &member,
        &mobile,
        json!({ "kind": "decision", "text": "x".repeat(TEXT_LIMIT) }),
    )
    .await;
}

// AC-11
// GIVEN a pinned decision
// WHEN each of text, kind and is_pinned is patched alone, then an empty text and an unknown kind are patched
// THEN each valid patch changes that field only and moves the sync id by one
// AND each invalid patch is 422 naming its field and the fact is unchanged
#[laravel::test]
async fn a_patch_changes_only_the_fields_it_names(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let fact = a_fact(
        &app,
        &member,
        &project,
        json!({ "kind": "decision", "text": "Use REST", "is_pinned": true }),
    )
    .await;
    let mut expected = fact.clone();
    let mut sync_id = last_sync_id(&workspace).await;

    for patch in [
        json!({ "text": "Use GraphQL" }),
        json!({ "kind": "constraint" }),
        json!({ "is_pinned": false }),
    ] {
        let reply: Value = app
            .patch(fact_url("acme", &project, &fact))
            .json(patch.clone())
            .acting_as(&member)
            .await
            .assert_ok()
            .json();

        expected
            .as_object_mut()
            .expect("a fact")
            .extend(patch.as_object().expect("a patch").clone());
        for field in ["text", "kind", "is_pinned", "author", "source", "superseded_by"] {
            assert_eq!(reply[field], expected[field], "{field} after {patch}");
        }
        sync_id += 1;
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }

    for (patch, field) in [(json!({ "text": "" }), "text"), (json!({ "kind": "mood" }), "kind")] {
        app.patch(fact_url("acme", &project, &fact))
            .json(patch)
            .acting_as(&member)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    assert_eq!(last_sync_id(&workspace).await, sync_id);
}

// AC-11
// GIVEN a fact of project PAY in workspace A, and a member of workspace B
// WHEN B's member lists, posts, patches or deletes through A's or B's slug
// AND the fact is patched or deleted under MOB's path, or an unknown fact id is used
// THEN every reply is 404 and nothing changes
#[laravel::test]
async fn a_fact_is_reachable_only_through_its_own_project_and_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let fact = a_fact(&app, &member, &payments, json!({ "kind": "risk", "text": "Pay risk" })).await;
    let outsider = a_user("owner-b@example.com").await;
    let other = a_workspace(&outsider, "beta").await;
    let before = (last_sync_id(&workspace).await, last_sync_id(&other).await);
    let unknown = json!({ "fact_id": uuid() });

    for slug in ["acme", "beta"] {
        app.get(facts_url(slug, &payments))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.post(facts_url(slug, &payments))
            .json(json!({ "kind": "risk", "text": "Hijacked" }))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.patch(fact_url(slug, &payments, &fact))
            .json(json!({ "text": "Hijacked" }))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.delete(fact_url(slug, &payments, &fact))
            .acting_as(&outsider)
            .await
            .assert_not_found();
    }
    app.patch(fact_url("acme", &mobile, &fact))
        .json(json!({ "text": "Moved" }))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.delete(fact_url("acme", &mobile, &fact))
        .acting_as(&member)
        .await
        .assert_not_found();
    app.patch(fact_url("acme", &payments, &unknown))
        .json(json!({ "text": "Nothing" }))
        .acting_as(&member)
        .await
        .assert_not_found();

    assert_eq!(the_facts(&app, &member, &payments).await, json!([fact]));
    assert_eq!(before, (last_sync_id(&workspace).await, last_sync_id(&other).await));
}

// AC-11
// GIVEN a fact and a read-only API key
// WHEN it lists, then creates, patches and deletes
// THEN the list is 200 and each write is 403 with nothing changed
#[laravel::test]
async fn a_read_only_token_cannot_write_facts(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let fact = a_fact(&app, &member, &project, json!({ "kind": "risk", "text": "Pay risk" })).await;
    let token = an_api_key(&app, &member, "read").await;

    app.get(facts_url("acme", &project)).token(&token).await.assert_ok();
    app.post(facts_url("acme", &project))
        .token(&token)
        .json(json!({ "kind": "risk", "text": "Late" }))
        .await
        .assert_forbidden();
    app.patch(fact_url("acme", &project, &fact))
        .token(&token)
        .json(json!({ "text": "Late" }))
        .await
        .assert_forbidden();
    app.delete(fact_url("acme", &project, &fact))
        .token(&token)
        .await
        .assert_forbidden();

    assert_eq!(the_facts(&app, &member, &project).await, json!([fact]));
}

// AC-11
// GIVEN a project that already holds 1000 facts
// WHEN a member records one more
// THEN the reply is 422 on text and nothing is added
#[laravel::test]
async fn a_project_cannot_exceed_its_fact_limit(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "MOB").await;
    let workspace_id = workspace.id;
    let project_id: laravel::str::Uuid = project["project_id"]
        .as_str()
        .expect("a project id")
        .parse()
        .expect("an id");
    let author_id = member.id;
    db::query!(
        "INSERT INTO facts (id, workspace_id, project_id, kind, text, author_id, created_at, updated_at) SELECT gen_random_uuid(), {workspace_id}, {project_id}, 'risk', 'fact ' || n, {author_id}, now(), now() FROM generate_series(1, 1000) AS n"
    )
    .statement()
    .await
    .expect("seeded facts");

    app.post(facts_url("acme", &project))
        .json(json!({ "kind": "risk", "text": "One too many" }))
        .acting_as(&member)
        .await
        .assert_unprocessable()
        .assert_invalid(&["text"]);

    app.assert_database_count("facts", 1000).await;
}
