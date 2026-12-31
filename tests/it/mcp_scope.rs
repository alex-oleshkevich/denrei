use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::models::User;
use http::{a_project, an_api_key, an_issue};
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace};
use serde_json::Value;

struct Site {
    app: Application,
    owner: User,
    pay_id: String,
    web_id: String,
    unlimited: String,
    limited: String,
}

fn text(value: &Value, field: &str) -> String {
    value[field].as_str().expect("a string field").to_owned()
}

fn structured(result: &Value) -> &Value {
    &result["structuredContent"]
}

async fn a_site(app: Application) -> Site {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let pay = a_project(&app, "acme", &owner, "PAY").await;
    let web = a_project(&app, "acme", &owner, "WEB").await;
    let pay_id = text(&pay, "project_id");
    let web_id = text(&web, "project_id");
    let unlimited = an_api_key(&app, &owner, "write").await;
    let limited = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "PAY only", "scope": "write", "project_ids": [pay_id] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    Site {
        app,
        owner,
        pay_id,
        web_id,
        unlimited,
        limited,
    }
}

impl Site {
    async fn call(&self, name: &str, arguments: Value) -> Value {
        tool(&self.app, &self.unlimited, name, arguments).await
    }

    async fn limited_call(&self, name: &str, arguments: Value) -> Value {
        tool(&self.app, &self.limited, name, arguments).await
    }

    async fn page(&self, home: &str, title: &str) -> String {
        let created = self.call("page_create", json!({ "home": home, "title": title })).await;

        text(&structured(&created)["page"], "page_id")
    }

    async fn epic(&self, project: &str, title: &str) -> String {
        let created = self
            .call("epic_create", json!({ "project": project, "title": title }))
            .await;

        text(&structured(&created)["epic"], "epic_id")
    }

    async fn issue_titles(&self, project: &str) -> Vec<String> {
        let listed = self.call("issue_list", json!({ "project": project })).await;

        structured(&listed)["issues"]
            .as_array()
            .expect("issues")
            .iter()
            .map(|issue| text(issue, "title"))
            .collect()
    }
}

// AC-8
// GIVEN PAY-1, WEB-1, PAY and WEB pages and memories
// WHEN a PAY-only token runs project_list, issue_list (no project), page_search (no home), memory_list PAY
// THEN no WEB item appears
#[laravel::test]
async fn mcp_lists_show_only_allowed_projects(app: Application) {
    let site = a_site(app).await;
    an_issue(
        &site.app,
        "acme",
        &json!({ "project_id": site.pay_id }),
        &site.owner,
        "Pay one",
    )
    .await;
    an_issue(
        &site.app,
        "acme",
        &json!({ "project_id": site.web_id }),
        &site.owner,
        "Web one",
    )
    .await;
    site.page("PAY", "Pay runbook").await;
    site.page("WEB", "Web runbook").await;
    site.page("wiki", "Wiki runbook").await;
    for project in ["PAY", "WEB"] {
        site.call(
            "memory_record",
            json!({ "project": project, "kind": "decision", "text": format!("{project} memory") }),
        )
        .await;
    }

    let projects = site.limited_call("project_list", json!({})).await;
    let issues = site.limited_call("issue_list", json!({})).await;
    let pages = site.limited_call("page_search", json!({ "query": "runbook" })).await;
    let recent = site.limited_call("page_search", json!({ "query": "" })).await;
    let memories = site.limited_call("memory_list", json!({ "project": "PAY" })).await;

    assert_eq!(
        structured(&projects)["projects"]
            .as_array()
            .expect("projects")
            .iter()
            .map(|project| text(project, "key"))
            .collect::<Vec<_>>(),
        ["PAY"]
    );
    assert_eq!(
        structured(&issues)["issues"]
            .as_array()
            .expect("issues")
            .iter()
            .map(|issue| text(issue, "title"))
            .collect::<Vec<_>>(),
        ["Pay one"]
    );
    for found in [&pages, &recent] {
        assert_eq!(
            structured(found)["pages"]
                .as_array()
                .expect("pages")
                .iter()
                .map(|page| text(page, "title"))
                .collect::<Vec<_>>(),
            ["Pay runbook"]
        );
    }
    assert_eq!(structured(&memories)["memories"][0]["text"], "PAY memory");
    assert_eq!(structured(&memories)["memories"].as_array().expect("memories").len(), 1);
    assert_eq!(
        failure_text(&site.limited_call("memory_list", json!({ "project": "WEB" })).await),
        "Unknown project 'WEB'."
    );
}

fn page_outside_calls(page_id: &str) -> Vec<(&'static str, Value, &'static str)> {
    vec![
        (
            "page_update",
            json!({ "page": page_id, "title": "Changed" }),
            "Not found.",
        ),
        ("page_move", json!({ "page": page_id, "home": "PAY" }), "Not found."),
        ("page_duplicate", json!({ "page": page_id }), "Not found."),
        ("page_delete", json!({ "page": page_id }), "Not found."),
        ("page_restore", json!({ "page": page_id }), "Not found."),
        (
            "page_create",
            json!({ "home": "WEB", "title": "New" }),
            "Unknown project 'WEB'.",
        ),
        (
            "page_create",
            json!({ "parent": page_id, "title": "New" }),
            "Not found.",
        ),
        (
            "page_create",
            json!({ "home": "wiki", "parent": page_id, "title": "New" }),
            "Not found.",
        ),
        (
            "page_create",
            json!({ "home": "PAY", "parent": page_id, "title": "New" }),
            "Not found.",
        ),
    ]
}

fn label_outside_calls() -> Vec<(&'static str, Value, &'static str)> {
    vec![
        (
            "label_create",
            json!({ "name": "Web label", "project": "WEB" }),
            "Unknown project 'WEB'.",
        ),
        ("label_list", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "label_update",
            json!({ "label_id": "00000000-0000-4000-8000-000000000000", "name": "Changed" }),
            "Not found.",
        ),
        (
            "label_delete",
            json!({ "label_id": "00000000-0000-4000-8000-000000000000" }),
            "Not found.",
        ),
        (
            "label_restore",
            json!({ "label_id": "00000000-0000-4000-8000-000000000000" }),
            "Not found.",
        ),
    ]
}

fn reference_outside_calls() -> [(&'static str, Value, &'static str); 3] {
    [
        (
            "reference_upload",
            json!({ "key": "WEB-1", "mime": "image/png", "size": 1 }),
            "Not found.",
        ),
        (
            "reference_add",
            json!({ "key": "WEB-1", "url": "https://example.com", "name": "Log" }),
            "Not found.",
        ),
        (
            "reference_remove",
            json!({ "key": "WEB-1", "reference_id": "00000000-0000-0000-0000-000000000001" }),
            "Not found.",
        ),
    ]
}

fn plan_outside_calls(plan_id: &str, mockup_id: &str) -> [(&'static str, Value, &'static str); 7] {
    [
        ("plan_get", json!({ "plan": plan_id }), "Not found."),
        (
            "plan_write",
            json!({ "plan": plan_id, "facts": [{ "id": "f", "kind": "decision", "text": "New" }] }),
            "Not found.",
        ),
        (
            "plan_draw",
            json!({ "plan": plan_id, "items": [{ "id": "s", "kind": "sticky" }] }),
            "Not found.",
        ),
        ("mockup_get", json!({ "mockup": mockup_id }), "Not found."),
        ("mockup_get", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "mockup_write",
            json!({ "plan": plan_id, "name": "New", "parts": {} }),
            "Not found.",
        ),
        (
            "mockup_write",
            json!({ "mockup": mockup_id, "edits": [] }),
            "Not found.",
        ),
    ]
}

fn environment_outside_calls(deployment_id: &str) -> [(&'static str, Value, &'static str); 4] {
    [
        ("environment_list", json!({ "project": "WEB" }), "Not found."),
        (
            "deployment_get",
            json!({ "deployment_id": deployment_id }),
            "Not found.",
        ),
        (
            "deployment_report",
            json!({ "project": "WEB", "environment": "Staging", "status": "running" }),
            "Not found.",
        ),
        (
            "deployment_report",
            json!({ "deployment_id": deployment_id, "status": "running" }),
            "Not found.",
        ),
    ]
}

fn outside_calls(
    plan: (&str, &str),
    epic_id: &str,
    page_id: &str,
    memory_id: &str,
    comment_id: &str,
) -> Vec<(&'static str, Value, &'static str)> {
    let mut calls = page_outside_calls(page_id);
    calls.extend(label_outside_calls());
    calls.extend(reference_outside_calls());
    calls.extend(app_outside_calls(epic_id));
    calls.extend(release_outside_calls(epic_id));
    calls.extend(plan_outside_calls(plan.0, plan.1));
    calls.extend(environment_outside_calls(epic_id));
    calls.extend(webhook_outside_calls());
    calls.extend(overview_outside_calls());
    calls.extend(question_outside_calls());
    calls.extend([
        ("project_get", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "project_update",
            json!({ "project": "WEB", "name": "Changed" }),
            "Unknown project 'WEB'.",
        ),
        ("issue_get", json!({ "key": "WEB-1" }), "Not found."),
        (
            "issue_update",
            json!({ "key": "WEB-1", "title": "Changed" }),
            "Not found.",
        ),
        ("issue_delete", json!({ "key": "WEB-1" }), "Not found."),
        ("issue_restore", json!({ "key": "WEB-1" }), "Not found."),
        (
            "comment_create",
            json!({ "key": "WEB-1", "body": "Hello" }),
            "Not found.",
        ),
        ("comment_list", json!({ "key": "WEB-1" }), "Not found."),
        (
            "comment_update",
            json!({ "comment_id": comment_id, "body": "Changed" }),
            "Not found.",
        ),
        ("comment_delete", json!({ "comment_id": comment_id }), "Not found."),
        ("comment_restore", json!({ "comment_id": comment_id }), "Not found."),
        (
            "issue_create",
            json!({ "project": "WEB", "title": "New", "type": "task" }),
            "Unknown project 'WEB'.",
        ),
        ("epic_get", json!({ "epic_id": epic_id }), "Not found."),
        (
            "epic_update",
            json!({ "epic_id": epic_id, "title": "Changed" }),
            "Not found.",
        ),
        ("epic_delete", json!({ "epic_id": epic_id }), "Not found."),
        ("epic_restore", json!({ "epic_id": epic_id }), "Not found."),
        ("epic_list", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        ("page_get", json!({ "page": page_id }), "Not found."),
        ("memory_forget", json!({ "memory_id": memory_id }), "Not found."),
        (
            "relation_add",
            json!({ "key": "PAY-1", "kind": "blocks", "other": "WEB-1" }),
            "Not found.",
        ),
        (
            "epic_create",
            json!({ "project": "WEB", "title": "New epic" }),
            "Unknown project 'WEB'.",
        ),
        (
            "memory_record",
            json!({ "project": "WEB", "kind": "decision", "text": "New memory" }),
            "Unknown project 'WEB'.",
        ),
        ("memory_list", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "relation_remove",
            json!({ "key": "PAY-1", "kind": "blocks", "other": "WEB-1" }),
            "Not found.",
        ),
        (
            "criteria_update",
            json!({ "key": "WEB-1", "mark": [{ "criterion_id": "00000000-0000-0000-0000-000000000001", "status": "passed" }] }),
            "Not found.",
        ),
        ("issue_list", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "epic_page_add",
            json!({ "epic_id": epic_id, "page": page_id }),
            "Not found.",
        ),
        (
            "epic_page_remove",
            json!({ "epic_id": epic_id, "page": page_id }),
            "Not found.",
        ),
        (
            "page_search",
            json!({ "query": "", "home": "WEB" }),
            "Unknown project 'WEB'.",
        ),
    ]);
    calls
}

// A key is no running session, so it asks nowhere in any project.
fn question_outside_calls() -> [(&'static str, Value, &'static str); 1] {
    [(
        "question_ask",
        json!({ "question": "Which project?" }),
        "Only an agent in a running Denrei session can ask here. Use an issue or a comment.",
    )]
}

fn overview_outside_calls() -> [(&'static str, Value, &'static str); 2] {
    [
        ("overview_get", json!({ "project": "WEB" }), "Unknown project 'WEB'."),
        (
            "overview_write",
            json!({ "project": "WEB", "title": "New", "blocks": [] }),
            "Unknown project 'WEB'.",
        ),
    ]
}

fn webhook_outside_calls() -> Vec<(&'static str, Value, &'static str)> {
    let webhook = json!({ "webhook_id": "00000000-0000-4000-8000-000000000000" });
    let delivery = json!({
        "webhook_id": "00000000-0000-4000-8000-000000000000",
        "delivery_id": "00000000-0000-4000-8000-000000000000",
    });

    [
        ("webhook_list", json!({})),
        (
            "webhook_create",
            json!({ "name": "Copy", "url": "https://hooks.example.com", "events": ["issue.created"], "projects": ["PAY"] }),
        ),
        ("webhook_update", webhook.clone()),
        ("webhook_delete", webhook.clone()),
        ("webhook_replace_secret", webhook.clone()),
        ("webhook_test", webhook.clone()),
        ("webhook_deliveries", webhook),
        ("webhook_delivery_get", delivery.clone()),
        ("webhook_resend", delivery),
    ]
    .map(|(name, arguments)| {
        (
            name,
            arguments,
            "This connection works in some projects only. Webhooks belong to the whole workspace.",
        )
    })
    .into()
}

fn app_outside_calls(app_id: &str) -> [(&'static str, Value, &'static str); 5] {
    [
        ("app_list", json!({ "project": "WEB" }), "Not found."),
        ("app_create", json!({ "project": "WEB", "name": "Web" }), "Not found."),
        (
            "app_update",
            json!({ "app_id": app_id, "name": "Changed" }),
            "Not found.",
        ),
        ("app_versions", json!({ "app_id": app_id }), "Not found."),
        (
            "app_set_version",
            json!({ "app_id": app_id, "version": "1.0" }),
            "Not found.",
        ),
    ]
}

fn release_outside_calls(release_id: &str) -> [(&'static str, Value, &'static str); 8] {
    [
        ("release_list", json!({ "project": "WEB" }), "Not found."),
        (
            "release_create",
            json!({ "project": "WEB", "version": "1.0" }),
            "Not found.",
        ),
        (
            "delivery_report",
            json!({ "project": "WEB", "app": "web", "version": "1.0", "status": "live" }),
            "Not found.",
        ),
        ("release_get", json!({ "release_id": release_id }), "Not found."),
        (
            "release_update",
            json!({ "release_id": release_id, "name": "Changed" }),
            "Not found.",
        ),
        ("release_delete", json!({ "release_id": release_id }), "Not found."),
        ("release_restore", json!({ "release_id": release_id }), "Not found."),
        ("release_ship", json!({ "release_id": release_id }), "Not found."),
    ]
}

// GIVEN a release in WEB and a key restricted to PAY
// WHEN the key calls release tools and routes in WEB
// THEN each reports that the resource was not found and the WEB activity stays private
#[laravel::test]
async fn releases_outside_the_scope_are_not_found(app: Application) {
    let site = a_site(app).await;
    let created = site
        .call("release_create", json!({ "project": "WEB", "version": "1.0" }))
        .await;
    let release_id = text(&structured(&created)["release"], "release_id");
    for (name, arguments, message) in release_outside_calls(&release_id) {
        assert_eq!(
            failure_text(&site.limited_call(name, arguments).await),
            message,
            "{name}"
        );
    }

    let releases = format!("/api/workspaces/acme/projects/{}/releases", site.web_id);
    let path = format!("{releases}/{release_id}");
    site.app
        .post(format!("{path}/ship"))
        .json(json!({}))
        .token(&site.limited)
        .await
        .assert_not_found();
    for url in [
        &releases,
        &path,
        &format!("{path}/activity"),
        &format!("{releases}/suggestion"),
    ] {
        site.app.get(url).token(&site.limited).await.assert_not_found();
    }
    site.app
        .post(&releases)
        .json(json!({ "version": "2.0" }))
        .token(&site.limited)
        .await
        .assert_not_found();
    site.app
        .patch(&path)
        .json(json!({ "name": "Changed" }))
        .token(&site.limited)
        .await
        .assert_not_found();
    site.app.delete(&path).token(&site.limited).await.assert_not_found();
    site.app
        .post(format!("{path}/restore"))
        .token(&site.limited)
        .await
        .assert_not_found();
}

// GIVEN an app in WEB and a key restricted to PAY
// WHEN the key calls app tools and app routes in WEB
// THEN each reports that the resource was not found
#[laravel::test]
async fn apps_outside_the_scope_are_not_found(app: Application) {
    let site = a_site(app).await;
    let created = site
        .call("app_create", json!({ "project": "WEB", "name": "Web" }))
        .await;
    let app_id = text(&structured(&created)["app"], "app_id");
    for (name, arguments, message) in app_outside_calls(&app_id) {
        assert_eq!(
            failure_text(&site.limited_call(name, arguments).await),
            message,
            "{name}"
        );
    }

    let path = format!("/api/workspaces/acme/projects/{}/apps", site.web_id);
    let app_path = format!("{path}/{app_id}");
    let versions = format!("{app_path}/versions");
    site.app.get(&path).token(&site.limited).await.assert_not_found();
    site.app
        .post(&path)
        .json(json!({ "name": "Other" }))
        .token(&site.limited)
        .await
        .assert_not_found();
    site.app
        .patch(&app_path)
        .json(json!({ "name": "Changed" }))
        .token(&site.limited)
        .await
        .assert_not_found();
    site.app.get(&versions).token(&site.limited).await.assert_not_found();
    site.app
        .post(&versions)
        .json(json!({ "version": "1.0" }))
        .token(&site.limited)
        .await
        .assert_not_found();
}

// AC-9
// GIVEN the tools the server lists
// WHEN a PAY-only token is aimed at another project with each of them
// THEN every tool but project_list, which takes no project, has a row in the table above that expects not found
#[laravel::test]
async fn every_mcp_tool_has_a_row_aimed_at_another_project(app: Application) {
    let site = a_site(app).await;

    let listed = rpc(&site.app, &site.limited, LEGACY_VERSION, "tools/list", json!({})).await;

    let mut listed_names = tool_names(&listed);
    let mut row_names: Vec<&str> = outside_calls(("", ""), "", "", "", "")
        .iter()
        .map(|(name, ..)| *name)
        .collect();
    listed_names.retain(|name| *name != "project_list");
    listed_names.sort_unstable();
    row_names.sort_unstable();
    row_names.dedup();
    assert_eq!(listed_names, row_names);
}

async fn a_web_plan(site: &Site) -> (String, String) {
    let plan = site
        .app
        .post("/api/workspaces/acme/plans")
        .json(json!({ "project_id": site.web_id }))
        .acting_as(&site.owner)
        .await
        .assert_created()
        .json();
    let plan_id = text(&plan, "plan_id");
    let screen = site
        .call(
            "mockup_write",
            json!({ "plan": plan_id, "name": "Web screen", "parts": {} }),
        )
        .await;
    let mockup_id = text(structured(&screen), "mockup_id");

    (plan_id, mockup_id)
}

// AC-9
// GIVEN a PAY-only token
// WHEN it calls project_get WEB, issue_get WEB-1, issue_update WEB-1, comment_create WEB-1, issue_create project WEB,
// epic_get and epic_update of a WEB epic, page_get, page_update and page_move of a WEB page, page_create home WEB or
// parent a WEB page (with and without home wiki), memory_forget of a WEB memory, relation_add PAY-1 blocks WEB-1,
// label_create project WEB
// THEN each returns the same tool error as for a missing item and nothing is written
#[laravel::test]
async fn mcp_ids_outside_the_scope_are_not_found(app: Application) {
    let site = a_site(app).await;
    an_issue(
        &site.app,
        "acme",
        &json!({ "project_id": site.pay_id }),
        &site.owner,
        "Pay one",
    )
    .await;
    an_issue(
        &site.app,
        "acme",
        &json!({ "project_id": site.web_id }),
        &site.owner,
        "Web one",
    )
    .await;
    let epic_id = site.epic("WEB", "Web epic").await;
    let page_id = site.page("WEB", "Web page").await;
    let comment = site
        .call("comment_create", json!({ "key": "WEB-1", "body": "Web comment" }))
        .await;
    let comment_id = text(&structured(&comment)["comment"], "comment_id");
    let memory = site
        .call(
            "memory_record",
            json!({ "project": "WEB", "kind": "decision", "text": "Web memory" }),
        )
        .await;
    let memory_id = text(&structured(&memory)["memory"], "memory_id");
    let missing = "00000000-0000-4000-8000-000000000000";
    let (plan_id, mockup_id) = a_web_plan(&site).await;

    let outside = outside_calls((&plan_id, &mockup_id), &epic_id, &page_id, &memory_id, &comment_id);
    for (name, arguments, message) in outside {
        let result = site.limited_call(name, arguments).await;
        assert_eq!(failure_text(&result), message, "{name}");
    }
    for (name, arguments) in [
        ("issue_get", json!({ "key": "WEB-9" })),
        ("epic_get", json!({ "epic_id": missing })),
        ("page_get", json!({ "page": missing })),
    ] {
        assert_eq!(failure_text(&site.limited_call(name, arguments).await), "Not found.");
    }

    assert_eq!(site.issue_titles("WEB").await, ["Web one"]);
    let issue = site.call("issue_get", json!({ "key": "WEB-1" })).await;
    assert_eq!(structured(&issue)["comments"].as_array().expect("comments").len(), 1);
    assert!(
        structured(&issue)["relations"]["relations"]
            .as_array()
            .expect("relations")
            .is_empty()
    );
    let page = site.call("page_get", json!({ "page": page_id })).await;
    assert_eq!(structured(&page)["page"]["title"], "Web page");
    assert_eq!(structured(&page)["page"]["home"], "WEB");
    assert_eq!(
        site.call("memory_list", json!({ "project": "WEB" })).await["structuredContent"]["memories"]
            .as_array()
            .expect("memories")
            .len(),
        1
    );
}

async fn api_reads_stay_hidden(site: &Site) {
    let issue_path = |key: &str| format!("/api/workspaces/acme/issues/{key}");
    let pay_one = site
        .app
        .get(issue_path("PAY-1"))
        .acting_as(&site.owner)
        .await
        .assert_ok()
        .json();
    let pay_project = format!("/api/workspaces/acme/projects/{}", site.pay_id);
    let one_path = format!("{pay_project}/issues/{}", text(&pay_one, "issue_id"));
    site.call(
        "issue_create",
        json!({ "project": "WEB", "title": "Mentions", "type": "task", "description": "needs PAY-1" }),
    )
    .await;
    site.call(
        "issue_create",
        json!({ "project": "PAY", "title": "Pay mentions", "type": "task", "description": "needs PAY-1" }),
    )
    .await;
    site.call(
        "page_create",
        json!({ "home": "wiki", "title": "Wiki note", "body": "needs PAY-1" }),
    )
    .await;
    for (project, title) in [("WEB", "Web launch"), ("PAY", "Pay launch")] {
        site.call(
            "epic_create",
            json!({ "project": project, "title": title, "description": "needs PAY-1" }),
        )
        .await;
    }
    let epic = site.epic("PAY", "Pay epic").await;
    let web_page = site.page("WEB", "Deploy").await;
    let pay_page = site.page("PAY", "Pay deploy").await;
    for page in [&web_page, &pay_page] {
        site.app
            .put(format!("{pay_project}/epics/{epic}/pages/{page}"))
            .acting_as(&site.owner)
            .await
            .assert_no_content();
    }

    let relations = site
        .app
        .get(format!("{one_path}/relations"))
        .token(&site.limited)
        .await
        .assert_ok()
        .json();
    let mentioned = site
        .app
        .get(format!("{one_path}/mentioned-in"))
        .token(&site.limited)
        .await
        .assert_ok()
        .json();
    let epic_pages = site
        .app
        .get(format!("{pay_project}/epics/{epic}/pages"))
        .token(&site.limited)
        .await
        .assert_ok()
        .json();

    let related: Vec<&str> = relations["relations"]
        .as_array()
        .expect("relations")
        .iter()
        .map(|relation| relation["issue"]["key"].as_str().expect("a key"))
        .collect();
    assert_eq!(related, ["PAY-2"]);
    assert!(mentioned["pages"].as_array().expect("pages").is_empty());
    let mentioning: Vec<&str> = mentioned["issues"]
        .as_array()
        .expect("issues")
        .iter()
        .map(|issue| issue["key"].as_str().expect("a key"))
        .collect();
    assert_eq!(mentioning, ["PAY-3"]);
    let mentioning_epics: Vec<&str> = mentioned["epics"]
        .as_array()
        .expect("epics")
        .iter()
        .map(|epic| epic["title"].as_str().expect("a title"))
        .collect();
    assert_eq!(mentioning_epics, ["Pay launch"]);
    let attached: Vec<&str> = epic_pages
        .as_array()
        .expect("pages")
        .iter()
        .map(|page| page["title"].as_str().expect("a title"))
        .collect();
    assert_eq!(attached, ["Pay deploy"]);
    activity_stays_hidden(site, &one_path).await;
}

async fn activity_stays_hidden(site: &Site, one_path: &str) {
    let mut hidden = Vec::new();
    for key in ["WEB-1", "WEB-2"] {
        let issue = site
            .app
            .get(format!("/api/workspaces/acme/issues/{key}"))
            .acting_as(&site.owner)
            .await
            .assert_ok()
            .json();
        hidden.push(text(&issue, "issue_id"));
    }

    let activity = site
        .app
        .get(format!("{one_path}/activity"))
        .token(&site.limited)
        .await
        .assert_ok()
        .json();

    let related: Vec<&Value> = activity
        .as_array()
        .expect("activity")
        .iter()
        .filter(|row| row["kind"] == "relation.added")
        .collect();
    assert_eq!(related.len(), 1);
    for id in &hidden {
        assert!(!activity.to_string().contains(id.as_str()));
    }
}

// AC-10
// GIVEN PAY-1 blocks WEB-1 and WEB-2, a WEB issue and a Wiki page mention PAY-1, and epic E in PAY has a WEB page
// WHEN a PAY-only token reads issue_get PAY-1, GET …/PAY-1/relations, …/mentioned-in and …/epics/E/pages
// THEN WEB-1, WEB-2, the WEB issue, the Wiki page and the WEB page are absent
// AND adding or removing a relation to WEB-1 is refused
#[laravel::test]
async fn cross_project_relations_and_links_stay_hidden(app: Application) {
    let site = a_site(app).await;
    let pay = json!({ "project_id": site.pay_id });
    let web = json!({ "project_id": site.web_id });
    an_issue(&site.app, "acme", &pay, &site.owner, "Pay one").await;
    an_issue(&site.app, "acme", &pay, &site.owner, "Pay two").await;
    an_issue(&site.app, "acme", &web, &site.owner, "Web one").await;
    an_issue(&site.app, "acme", &web, &site.owner, "Web two").await;
    for (other, kind) in [("WEB-1", "blocks"), ("WEB-2", "blocks"), ("PAY-2", "related")] {
        site.call("relation_add", json!({ "key": "PAY-1", "kind": kind, "other": other }))
            .await;
    }

    let issue = site.limited_call("issue_get", json!({ "key": "PAY-1" })).await;
    let refused = site
        .limited_call(
            "relation_add",
            json!({ "key": "PAY-1", "kind": "related", "other": "WEB-1" }),
        )
        .await;

    let related: Vec<String> = structured(&issue)["relations"]["relations"]
        .as_array()
        .expect("relations")
        .iter()
        .map(|relation| text(&relation["issue"], "key"))
        .collect();
    assert_eq!(related, ["PAY-2"]);
    assert_eq!(failure_text(&refused), "Not found.");
    let removed = site
        .limited_call(
            "relation_remove",
            json!({ "key": "PAY-1", "kind": "blocks", "other": "WEB-1" }),
        )
        .await;
    assert_eq!(failure_text(&removed), "Not found.");
    let all = site.call("issue_get", json!({ "key": "PAY-1" })).await;
    assert_eq!(
        structured(&all)["relations"]["relations"]
            .as_array()
            .expect("relations")
            .len(),
        3
    );

    api_reads_stay_hidden(&site).await;
}

// AC-11
// GIVEN a PAY-only token
// WHEN it calls page_search home wiki, page_get of a Wiki page, page_create home wiki and page_move to wiki
// THEN each answers "Unknown home 'wiki'." or "Not found."
#[laravel::test]
async fn a_limited_connection_does_not_reach_the_wiki(app: Application) {
    let site = a_site(app).await;
    let wiki_page = site.page("wiki", "Coding standards").await;
    let pay_page = site.page("PAY", "Pay page").await;

    for (name, arguments, message) in [
        (
            "page_search",
            json!({ "query": "", "home": "wiki" }),
            "Unknown home 'wiki'.",
        ),
        ("page_get", json!({ "page": wiki_page }), "Not found."),
        (
            "page_create",
            json!({ "home": "wiki", "title": "New" }),
            "Unknown home 'wiki'.",
        ),
        (
            "page_move",
            json!({ "page": pay_page, "home": "wiki" }),
            "Unknown home 'wiki'.",
        ),
        ("page_move", json!({ "page": wiki_page, "home": "PAY" }), "Not found."),
        ("page_duplicate", json!({ "page": wiki_page }), "Not found."),
        (
            "page_update",
            json!({ "page": wiki_page, "title": "Changed" }),
            "Not found.",
        ),
    ] {
        let result = site.limited_call(name, arguments).await;
        assert_eq!(failure_text(&result), message, "{name}");
    }

    let wiki = site.call("page_get", json!({ "page": wiki_page })).await;
    assert_eq!(structured(&wiki)["page"]["title"], "Coding standards");
    assert_eq!(structured(&wiki)["page"]["home"], "wiki");
    let moved = site.call("page_get", json!({ "page": pay_page })).await;
    assert_eq!(structured(&moved)["page"]["home"], "PAY");
}

// GIVEN a WEB label and a workspace label
// WHEN a PAY-only token lists, updates, deletes and restores them
// THEN each is not found and the labels stay as they were
#[laravel::test]
async fn labels_outside_the_scope_are_not_found(app: Application) {
    let site = a_site(app).await;
    let web = site
        .call("label_create", json!({ "name": "Web", "project": "WEB" }))
        .await;
    let wide = site.call("label_create", json!({ "name": "Wide" })).await;
    let web_id = text(&structured(&web)["label"], "label_id");
    let wide_id = text(&structured(&wide)["label"], "label_id");

    for label_id in [&web_id, &wide_id] {
        for (name, arguments) in [
            ("label_update", json!({ "label_id": label_id, "name": "Changed" })),
            ("label_delete", json!({ "label_id": label_id })),
            ("label_restore", json!({ "label_id": label_id })),
        ] {
            assert_eq!(
                failure_text(&site.limited_call(name, arguments).await),
                "Not found.",
                "{name}"
            );
        }
    }
    let listed = site.limited_call("label_list", json!({})).await;

    assert_eq!(failure_text(&listed), "Not found.");
    let names = site.call("label_list", json!({ "project": "WEB" })).await;
    assert_eq!(structured(&names)["labels"].as_array().expect("labels").len(), 2);
    assert!(
        structured(&names)["labels"]
            .as_array()
            .expect("labels")
            .iter()
            .all(|label| label["deleted_at"].is_null())
    );
}

// GIVEN a key limited to PAY and a key with no limit, in a workspace with an owner
// WHEN each calls project_get on PAY
// THEN the limited key sees the member without an email
// AND the unlimited key sees the owner's email
#[laravel::test]
async fn project_get_hides_member_emails_from_a_limited_key(app: Application) {
    let site = a_site(app).await;

    let limited = site.limited_call("project_get", json!({ "project": "PAY" })).await;
    let unlimited = site.call("project_get", json!({ "project": "PAY" })).await;

    assert!(!structured(&limited).to_string().contains("owner@example.com"));
    assert_eq!(
        structured(&limited)["members"][0]["name"],
        structured(&unlimited)["members"][0]["name"]
    );
    assert_eq!(structured(&unlimited)["members"][0]["email"], "owner@example.com");
}
