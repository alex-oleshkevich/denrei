use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use std::collections::BTreeSet;

use app::actions::webhooks::EVENTS;
use app::models::{User, Webhook, Workspace};
use http::{a_project, a_workspace_with_member, an_api_key, app_allowing_private_urls};
use laravel::db;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

const WEBHOOKS_PER_WORKSPACE: usize = 20;
const WEBHOOKS_URL: &str = "/api/workspaces/acme/webhooks";

fn a_body() -> Value {
    json!({
        "name": "Deploys",
        "url": "https://hooks.example.com/denrei",
        "events": ["issue.created", "comment.created"],
        "project_ids": null,
    })
}

fn webhook_url(webhook: &Value) -> String {
    format!(
        "{WEBHOOKS_URL}/{}",
        webhook["webhook_id"].as_str().expect("a webhook id")
    )
}

async fn an_admin(workspace: &Workspace) -> User {
    let admin = a_user("admin@example.com").await;
    join(workspace, &admin, "admin").await;

    admin
}

async fn a_webhook(app: &Application, user: &User) -> Value {
    app.post(WEBHOOKS_URL)
        .json(a_body())
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

// GIVEN an admin
// WHEN they create a webhook, list it, replace its secret, edit it and delete it
// THEN only the replies to create and replace hold a secret, and the stored one is encrypted
#[laravel::test]
async fn an_admin_manages_a_webhook_and_sees_its_secret_once(app: Application) {
    let (workspace, _) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;

    let created = a_webhook(&app, &admin).await;
    let first_secret = created["secret"].as_str().expect("a secret").to_owned();
    let replaced: Value = app
        .post(format!("{}/secret", webhook_url(&created)))
        .acting_as(&admin)
        .await
        .assert_ok()
        .json();
    let second_secret = replaced["secret"].as_str().expect("a secret").to_owned();
    let edited = app
        .patch(webhook_url(&created))
        .json(json!({ "name": "Chat", "events": ["page.moved"], "is_enabled": false }))
        .acting_as(&admin)
        .await
        .assert_ok()
        .text();
    let listed = app.get(WEBHOOKS_URL).acting_as(&admin).await.assert_ok().text();
    let stored = db::query!("SELECT secret FROM webhooks")
        .scalar::<String>()
        .await
        .expect("a query")
        .expect("a secret");

    assert!(first_secret.starts_with("whsec_") && first_secret != second_secret);
    for text in [&edited, &listed, &stored] {
        assert!(!text.contains("whsec_") && !text.contains(&second_secret));
    }
    let edited: Value = serde_json::from_str(&edited).expect("json");
    assert_eq!(edited["name"], "Chat");
    assert_eq!(edited["events"], json!(["page.moved"]));
    assert_eq!(edited["is_enabled"], false);
    assert_eq!(edited["url"], created["url"]);

    app.delete(webhook_url(&created))
        .acting_as(&admin)
        .await
        .assert_no_content();
    app.assert_database_count("webhooks", 0).await;
}

// GIVEN a webhook of acme
// WHEN a member, the member's API key, the owner of another workspace and an admin's read-only key use it
// THEN they get 403, 403 and 404, and the read-only key reads but cannot write
#[laravel::test]
async fn only_managers_and_their_keys_reach_webhooks(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;
    let webhook = a_webhook(&app, &admin).await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let member_key = an_api_key(&app, &member, "write").await;
    let read_key = an_api_key(&app, &admin, "read").await;
    let deliveries_url = format!("{}/deliveries", webhook_url(&webhook));

    for url in [WEBHOOKS_URL.to_owned(), webhook_url(&webhook), deliveries_url] {
        app.get(url.clone()).acting_as(&member).await.assert_forbidden();
        app.get(url.clone()).acting_as(&outsider).await.assert_not_found();
        app.get(url.clone()).token(&member_key).await.assert_forbidden();
        app.get(url).token(&read_key).await.assert_ok();
    }
    app.post(WEBHOOKS_URL)
        .json(a_body())
        .token(&read_key)
        .await
        .assert_forbidden();
    app.post(WEBHOOKS_URL)
        .json(a_body())
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.get(webhook_url(&webhook).replace("acme", "globex"))
        .acting_as(&outsider)
        .await
        .assert_not_found();
}

// GIVEN an admin's API key
// WHEN an agent creates a webhook for one project over MCP, widens it to every project and lists it
// THEN only the reply to create holds the secret, and a member's key is refused
#[laravel::test]
async fn an_admin_manages_a_webhook_over_mcp(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;
    let project = a_project(&app, "acme", &admin, "PAY").await;
    let key = an_api_key(&app, &admin, "write").await;
    let member_key = an_api_key(&app, &member, "write").await;
    let mut arguments = a_body();
    arguments["projects"] = json!(["PAY"]);
    arguments.as_object_mut().expect("an object").remove("project_ids");

    let refused = tool(&app, &member_key, "webhook_create", arguments.clone()).await;
    let created = tool(&app, &key, "webhook_create", arguments).await["structuredContent"]["webhook"].clone();
    let updated = tool(
        &app,
        &key,
        "webhook_update",
        json!({ "webhook_id": created["webhook_id"], "all_projects": true }),
    )
    .await;
    let listed = tool(&app, &key, "webhook_list", json!({})).await;

    assert_eq!(failure_text(&refused), "Forbidden.");
    assert_eq!(created["project_ids"], json!([project["project_id"]]));
    assert!(created["secret"].as_str().expect("a secret").starts_with("whsec_"));
    assert_eq!(updated["structuredContent"]["webhook"]["project_ids"], Value::Null);
    let listed = &listed["structuredContent"];
    assert_eq!(listed["webhooks"][0]["webhook_id"], created["webhook_id"]);
    assert_eq!(listed["events"], json!(EVENTS));
    assert!(!listed.to_string().contains("whsec_"));
}

// GIVEN an admin and a project of another workspace
// WHEN they send a bad address, event list or project list, or a webhook past the limit
// THEN each reply is 422 and names the field
#[laravel::test]
async fn a_webhook_is_checked_before_it_is_saved(app: Application) {
    let (workspace, _) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let foreign = a_project(&app, "globex", &outsider, "GLO").await;
    let cases = [
        ("url", json!("http://hooks.example.com")),
        ("url", json!("https://169.254.169.254/latest")),
        ("url", json!("https://100.64.0.1")),
        ("events", json!([])),
        ("events", json!(["issue.exploded"])),
        ("project_ids", json!([])),
        ("project_ids", json!([foreign["project_id"]])),
    ];

    for (field, value) in cases {
        let mut body = a_body();
        body[field] = value;
        app.post(WEBHOOKS_URL)
            .json(body)
            .acting_as(&admin)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }

    for _ in 0..WEBHOOKS_PER_WORKSPACE {
        a_webhook(&app, &admin).await;
    }
    app.post(WEBHOOKS_URL)
        .json(a_body())
        .acting_as(&admin)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
}

// GIVEN a server that allows private addresses for webhooks
// WHEN an admin saves an internal https address
// THEN it is accepted
#[laravel::test(app = app_allowing_private_urls)]
async fn an_operator_can_allow_internal_addresses(app: Application) {
    let (workspace, _) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;
    let mut body = a_body();
    body["url"] = json!("https://10.0.0.5/hook");

    app.post(WEBHOOKS_URL)
        .json(body)
        .acting_as(&admin)
        .await
        .assert_created();
}

// GIVEN a webhook that Denrei turned off
// WHEN an admin turns it on
// THEN the failure and its reason are gone
#[laravel::test]
async fn turning_a_webhook_on_clears_its_failure(app: Application) {
    let (workspace, _) = a_workspace_with_member().await;
    let admin = an_admin(&workspace).await;
    let created = a_webhook(&app, &admin).await;
    let mut webhook = Webhook::query().first().await.expect("a query").expect("a webhook");
    let now = laravel::now().timestamp();
    laravel::model::update!(webhook {
        is_enabled: false,
        failing_since: Some(now),
        disabled_reason: Some("Dead.".to_owned())
    })
    .await
    .expect("an update");

    let view: Value = app
        .patch(webhook_url(&created))
        .json(json!({ "is_enabled": true }))
        .acting_as(&admin)
        .await
        .assert_ok()
        .json();

    assert_eq!(view["is_enabled"], true);
    assert_eq!(
        (&view["failing_since"], &view["disabled_reason"]),
        (&Value::Null, &Value::Null)
    );
}

// GIVEN the events that the settings page offers
// WHEN they are compared with the events that the server knows
// THEN they are the same
#[test]
fn the_settings_page_offers_every_event() {
    let page = include_str!("../../ui/src/features/settings/webhooks/webhooks-data.ts");
    let offered: BTreeSet<&str> = page
        .lines()
        .filter_map(|line| line.trim().strip_prefix("[\"")?.split('"').next())
        .filter(|event| *event != "webhook.test")
        .collect();

    assert_eq!(offered, EVENTS.iter().copied().collect::<BTreeSet<_>>());
}
