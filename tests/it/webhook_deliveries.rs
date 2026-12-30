use crate::common::roster;

use crate::common::http;

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use app::actions::pages::{NewPage, create_page};
use app::actions::projects::ProjectScope;
use app::actions::webhook_deliveries::{delete_old_deliveries, requeue_lost_deliveries, resend};
use app::jobs::send_webhook::SendWebhook;
use app::models::{User, Webhook, WebhookDelivery, WebhookDeliveryState, Workspace};
use axum::Router;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use hmac::{Hmac, KeyInit, Mac};
use http::{
    a_comment, a_project, a_workspace_with_member, allow_http_urls, an_issue, app_allowing_private_urls, issue_url,
};
use laravel::db::{self, Json};
use laravel::model::{create, update};
use laravel::queue;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};
use sha2::Sha256;
use tokio::net::TcpListener;

const SECRET: &str = "whsec_test";
const ATTEMPTS: u32 = 7;

#[derive(Clone, Default)]
struct Receiver {
    url: String,
    answers: Arc<Mutex<VecDeque<u16>>>,
    requests: Arc<Mutex<Vec<(HeaderMap, String)>>>,
}

impl Receiver {
    /// Gives the answers in order, then 200.
    async fn answering(answers: &[u16]) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
        let receiver = Self {
            url: format!("http://{}/hook", listener.local_addr().expect("an address")),
            answers: Arc::new(Mutex::new(answers.iter().copied().collect())),
            requests: Arc::default(),
        };
        let (answers, requests) = (receiver.answers.clone(), receiver.requests.clone());
        let handler = async move |headers: HeaderMap, body: String| {
            requests.lock().expect("a lock").push((headers, body));
            let status = answers.lock().expect("a lock").pop_front().unwrap_or(200);
            StatusCode::from_u16(status).expect("a status")
        };
        let app = Router::new().route("/hook", post(handler));
        tokio::spawn(async move { axum::serve(listener, app).await });

        receiver
    }

    fn requests(&self) -> Vec<(HeaderMap, String)> {
        self.requests.lock().expect("a lock").clone()
    }
}

async fn a_webhook(workspace: &Workspace, user: &User, url: &str, events: &[&str]) -> Webhook {
    allow_http_urls().await;
    create!(Webhook {
        workspace_id: workspace.id,
        name: "Deploys",
        url,
        secret: SECRET.to_owned(),
        events: Json(events.iter().map(|event| (*event).to_owned()).collect::<Vec<_>>()),
        created_by: user.id,
    })
    .await
    .expect("a webhook")
}

async fn deliveries() -> Vec<WebhookDelivery> {
    WebhookDelivery::query()
        .order_by(WebhookDelivery::created_at.asc())
        .get()
        .await
        .expect("the deliveries")
}

async fn the_webhook() -> Webhook {
    Webhook::query().first().await.expect("a query").expect("a webhook")
}

fn signature_of(headers: &HeaderMap, body: &str) -> String {
    let timestamp = headers["denrei-timestamp"].to_str().expect("a timestamp");
    let mut mac = Hmac::<Sha256>::new_from_slice(SECRET.as_bytes()).expect("a key");
    mac.update(format!("{timestamp}.{body}").as_bytes());

    format!("v1={}", hex::encode(mac.finalize().into_bytes()))
}

fn assert_signed_alike(requests: &[(HeaderMap, String)], delivery: &WebhookDelivery) {
    for (headers, body) in requests {
        assert_eq!(
            headers["idempotency-key"],
            delivery.activity_id.expect("an id").to_string()
        );
        assert_eq!(headers["denrei-event"], delivery.event);
        assert_eq!(headers["denrei-signature"], signature_of(headers, body));
        assert_eq!(body, &requests[0].1);
    }
}

// GIVEN a webhook for status changes and comments whose server fails once and then accepts
// WHEN a member moves an issue, and the job runs twice
// THEN both requests hold the same signed body and key, with the item, the old and new status, and the actor
#[laravel::test(app = app_allowing_private_urls)]
async fn a_change_arrives_signed_and_a_retry_repeats_it(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let statuses = app
        .get(http::statuses_url("acme", &project))
        .acting_as(&member)
        .await
        .json();
    let receiver = Receiver::answering(&[500]).await;
    a_webhook(&workspace, &member, &receiver.url, &["issue.status_changed"]).await;
    let queue = queue::fake();

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "status_id": statuses[1]["status_id"], "priority": 3 }))
        .acting_as(&member)
        .await
        .assert_ok();
    queue.assert_pushed_times::<SendWebhook>(1);
    let delivery = deliveries().await.pop().expect("a delivery");
    let job = |delivery_id| SendWebhook {
        delivery_id,
        earlier_attempts: 0,
    };
    app.job(job(delivery.id)).attempt(1).await.assert_failed();
    assert!(the_webhook().await.failing_since.is_some());
    app.job(job(delivery.id)).attempt(2).await.assert_succeeded();

    let requests = receiver.requests();
    assert_eq!(requests.len(), 2);
    assert_signed_alike(&requests, &delivery);
    let body: Value = serde_json::from_str(&requests[0].1).expect("json");
    assert_eq!(body["project"]["key"], "PAY");
    assert_eq!(body["actor"]["kind"], "human");
    assert_eq!(body["issue"]["key"], "PAY-1");
    assert_eq!(
        body["change"],
        json!({
            "field": "status",
            "from": { "id": statuses[0]["status_id"], "name": statuses[0]["name"] },
            "to": { "id": statuses[1]["status_id"], "name": statuses[1]["name"] },
        })
    );
    let delivery = deliveries().await.pop().expect("a delivery");
    assert_eq!(
        (delivery.state, delivery.attempts),
        (WebhookDeliveryState::Delivered, 2)
    );
    assert!(the_webhook().await.failing_since.is_none());
}

// GIVEN a webhook for project PAY only, and one that is off
// WHEN issues are created in PAY and MOB, and a wiki page is created
// THEN only the issue of PAY is queued, once
#[laravel::test]
async fn a_webhook_gets_only_events_of_its_projects(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let payments = a_project(&app, "acme", &member, "PAY").await;
    let mobile = a_project(&app, "acme", &member, "MOB").await;
    let events = ["issue.created", "page.created"];
    let mut picked = a_webhook(&workspace, &member, "https://example.com", &events).await;
    update!(picked { all_projects: false }).await.expect("an update");
    let project_id: Uuid = payments["project_id"].as_str().expect("an id").parse().expect("a uuid");
    picked.projects().sync([project_id].as_slice()).await.expect("a sync");
    let mut off = a_second_webhook(&workspace, &member, &events).await;
    update!(off { is_enabled: false }).await.expect("an update");

    an_issue(&app, "acme", &payments, &member, "Ours").await;
    an_issue(&app, "acme", &mobile, &member, "Theirs").await;
    app.post("/api/workspaces/acme/pages")
        .json(json!({ "title": "Runbook" }))
        .acting_as(&member)
        .await
        .assert_created();

    let queued = deliveries().await;
    assert_eq!(queued.len(), 1);
    assert_eq!(
        (queued[0].webhook_id, queued[0].event.as_str()),
        (picked.id, "issue.created")
    );
}

// GIVEN a webhook for PAY and a page in PAY
// WHEN the page moves to MOB before delivery and an issue in PAY links to one in MOB
// THEN the receiver gets only the new PAY issue
#[laravel::test(app = app_allowing_private_urls)]
async fn moved_pages_and_linked_issues_stay_in_scope(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let mob = a_project(&app, "acme", &member, "MOB").await;
    let receiver = Receiver::answering(&[]).await;
    let events = ["issue.created", "page.created", "relation.added"];
    let mut webhook = a_webhook(&workspace, &member, &receiver.url, &events).await;
    update!(webhook { all_projects: false }).await.unwrap();
    let project_id: Uuid = pay["project_id"].as_str().unwrap().parse().unwrap();
    webhook.projects().sync([project_id].as_slice()).await.unwrap();

    let pages = "/api/workspaces/acme/pages";
    let page: Value = app
        .post(pages)
        .json(json!({ "title": "Plan", "project_id": project_id }))
        .acting_as(&member)
        .await
        .assert_created()
        .json();
    app.patch(format!("{pages}/{}", page["page_id"].as_str().unwrap()))
        .json(json!({ "project_id": mob["project_id"] }))
        .acting_as(&member)
        .await
        .assert_ok();

    let ours = an_issue(&app, "acme", &pay, &member, "Ours").await;
    let other = an_issue(&app, "acme", &mob, &member, "Theirs").await;
    let url = issue_url("acme", &pay, &ours);
    app.put(format!(
        "{url}/relations/related/{}",
        other["issue_id"].as_str().unwrap()
    ))
    .json(json!({}))
    .acting_as(&member)
    .await
    .assert_ok();

    for delivery in deliveries().await {
        app.job(SendWebhook {
            delivery_id: delivery.id,
            earlier_attempts: 0,
        })
        .await
        .assert_succeeded();
    }
    let requests = receiver.requests();
    assert_eq!(requests.len(), 1);
    assert_eq!(requests[0].0["denrei-event"], "issue.created");
}

// GIVEN a webhook for every event of PAY
// WHEN an issue is created and a preview starts in PAY, and PAY leaves the webhook before the preview is removed
// THEN the receiver gets the issue and the start, and the removal is never sent
#[laravel::test(app = app_allowing_private_urls)]
async fn a_webhook_for_all_events_gets_them_while_it_covers_the_project(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let pay = a_project(&app, "acme", &member, "PAY").await;
    let receiver = Receiver::answering(&[]).await;
    let mut webhook = a_webhook(&workspace, &member, &receiver.url, &["*"]).await;
    update!(webhook { all_projects: false }).await.unwrap();
    let project_id: Uuid = pay["project_id"].as_str().unwrap().parse().unwrap();
    webhook.projects().sync([project_id].as_slice()).await.unwrap();
    let report = async |status: &str| {
        app.post(format!("/api/workspaces/acme/projects/{project_id}/deployments"))
            .json(json!({
                "environment": "pr-97", "pull_request": "https://github.com/acme/shop/pull/97", "status": status,
            }))
            .acting_as(&member)
            .await
            .assert_successful();
    };
    let send_all = async || {
        for delivery in deliveries().await {
            app.job(SendWebhook {
                delivery_id: delivery.id,
                earlier_attempts: 0,
            })
            .attempt(1)
            .await
            .assert_succeeded();
        }
    };

    an_issue(&app, "acme", &pay, &member, "Ours").await;
    report("running").await;
    send_all().await;
    report("removed").await;
    webhook.projects().sync([].as_slice() as &[Uuid]).await.unwrap();
    send_all().await;

    let events: Vec<String> = receiver
        .requests()
        .iter()
        .map(|(headers, _)| headers["denrei-event"].to_str().unwrap().to_owned())
        .collect();
    assert_eq!(events, ["issue.created", "deployment.started"]);
    let removed = deliveries().await.pop().unwrap();
    assert_eq!(
        (removed.event.as_str(), removed.state),
        ("environment.deleted", WebhookDeliveryState::Failed)
    );
}

async fn a_second_webhook(workspace: &Workspace, user: &User, events: &[&str]) -> Webhook {
    create!(Webhook {
        workspace_id: workspace.id,
        name: "Second",
        url: "https://example.org",
        secret: SECRET.to_owned(),
        events: Json(events.iter().map(|event| (*event).to_owned()).collect::<Vec<_>>()),
        created_by: user.id,
    })
    .await
    .expect("a webhook")
}

// GIVEN a webhook for descriptions
// WHEN a member saves the description twice within ten minutes
// THEN one delivery waits for the end of that time
#[laravel::test]
async fn edits_of_one_text_are_one_late_message(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    a_webhook(
        &workspace,
        &member,
        "https://example.com",
        &["issue.description_changed"],
    )
    .await;

    for description in ["One", "Two"] {
        app.patch(issue_url("acme", &project, &issue))
            .json(json!({ "description": description }))
            .acting_as(&member)
            .await
            .assert_ok();
    }

    queue.assert_pushed_times::<SendWebhook>(1);
    queue.assert_pushed_where::<SendWebhook>(|job| job.delay() == 630.seconds());
}

// GIVEN an issue of another workspace
// WHEN an issue here gets that issue's id as its title
// THEN the message holds the id as the text it is, and nothing about the other issue
#[laravel::test(app = app_allowing_private_urls)]
async fn an_id_in_a_text_does_not_reveal_another_workspace(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    let foreign_project = a_project(&app, "globex", &outsider, "GLO").await;
    let foreign = an_issue(&app, "globex", &foreign_project, &outsider, "Secret merger").await;
    let receiver = Receiver::answering(&[]).await;
    a_webhook(&workspace, &member, &receiver.url, &["issue.title_changed"]).await;

    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "title": foreign["issue_id"] }))
        .acting_as(&member)
        .await
        .assert_ok();

    let (_, body) = receiver.requests().pop().expect("a request");
    assert!(!body.contains("Secret merger"));
    let body: Value = serde_json::from_str(&body).expect("json");
    assert_eq!(body["change"]["to"], foreign["issue_id"]);
}

// GIVEN a server that always answers 500
// WHEN the last attempt is over
// THEN the job ends without an error and the delivery is failed
// AND after three days without a success the webhook is off, and what still waits for it is not sent
#[laravel::test(app = app_allowing_private_urls)]
async fn a_dead_server_ends_the_delivery_and_then_the_webhook(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let receiver = Receiver::answering(&[500, 302, 500]).await;
    a_webhook(&workspace, &member, &receiver.url, &["issue.created"]).await;
    for title in ["One", "Two", "Three"] {
        an_issue(&app, "acme", &project, &member, title).await;
    }
    let ids: Vec<Uuid> = deliveries().await.iter().map(|delivery| delivery.id).collect();
    let job = |index: usize| SendWebhook {
        delivery_id: ids[index],
        earlier_attempts: 0,
    };

    app.job(job(0)).attempt(ATTEMPTS).await.assert_succeeded();
    app.travel(4.days());
    app.job(job(1)).attempt(1).await.assert_failed();
    app.job(job(2)).attempt(1).await.assert_succeeded();

    assert_eq!(receiver.requests().len(), 2);
    let ended = deliveries().await;
    assert_eq!(
        (ended[0].state, ended[0].http_status),
        (WebhookDeliveryState::Failed, Some(500))
    );
    assert_eq!(
        (ended[1].state, ended[1].http_status),
        (WebhookDeliveryState::Queued, Some(302))
    );
    assert_eq!(
        (ended[2].state, ended[2].http_status),
        (WebhookDeliveryState::Failed, None)
    );
    let webhook = the_webhook().await;
    assert!(!webhook.is_enabled && webhook.disabled_reason.is_some());
}

// GIVEN a saved address that is private, on a server that does not allow it
// WHEN the job runs
// THEN nothing is sent and the error does not name the address
#[laravel::test]
async fn a_private_address_is_refused_at_every_send(app: Application) {
    let _queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let receiver = Receiver::answering(&[]).await;
    a_webhook(&workspace, &member, &receiver.url, &["issue.created"]).await;
    let localhost = receiver.url.replace("127.0.0.1", "localhost");
    an_issue(&app, "acme", &project, &member, "Pay").await;
    let delivery_id = deliveries().await[0].id;

    let job = || SendWebhook {
        delivery_id,
        earlier_attempts: 0,
    };
    app.job(job()).attempt(1).await.assert_failed();
    let mut webhook = the_webhook().await;
    update!(webhook { url: localhost }).await.expect("an update");
    app.job(job()).attempt(2).await.assert_failed();

    assert!(receiver.requests().is_empty());
    let error = deliveries().await[0].error.clone().expect("an error");
    assert!(!error.contains("127.0.0.1") && !error.contains("localhost"));
}

// GIVEN a delivery whose first attempt failed, with its retry waiting
// WHEN it is sent again and fails, and then the old retry and the new one run
// THEN the old retry sends nothing, and the new one goes on to deliver
#[laravel::test(app = app_allowing_private_urls)]
async fn sending_again_replaces_the_waiting_retry(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let receiver = Receiver::answering(&[500, 500]).await;
    let webhook = a_webhook(&workspace, &member, &receiver.url, &["issue.created"]).await;
    an_issue(&app, "acme", &project, &member, "Pay").await;
    let delivery_id = deliveries().await[0].id;
    let job = |earlier_attempts| SendWebhook {
        delivery_id,
        earlier_attempts,
    };

    app.job(job(0)).attempt(1).await.assert_failed();
    resend(workspace.id, webhook.id, delivery_id, member.id)
        .await
        .expect("a second job");
    queue.assert_pushed_where::<SendWebhook>(|job| job.earlier_attempts == 1);
    app.job(job(1)).attempt(1).await.assert_failed();
    app.job(job(0)).attempt(2).await.assert_succeeded();
    assert_eq!(receiver.requests().len(), 2);
    app.job(job(1)).attempt(2).await.assert_succeeded();

    assert_eq!(receiver.requests().len(), 3);
    let delivery = deliveries().await.pop().expect("a delivery");
    assert_eq!(
        (delivery.state, delivery.attempts),
        (WebhookDeliveryState::Delivered, 3)
    );
}

// GIVEN a delivered comment event
// WHEN an admin reads the log, opens the row and sends it again
// THEN the row has the sent body, and the second request repeats the key and the body
#[laravel::test(app = app_allowing_private_urls)]
async fn a_delivery_can_be_read_and_sent_again(app: Application) {
    let (workspace, member) = a_workspace_with_member().await;
    let admin = a_user("admin@example.com").await;
    join(&workspace, &admin, "admin").await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &member, "Pay").await;
    let receiver = Receiver::answering(&[]).await;
    let webhook = a_webhook(&workspace, &member, &receiver.url, &["comment.created"]).await;
    let base = format!("/api/workspaces/acme/webhooks/{}", webhook.id);

    a_comment(&app, "acme", &project, &issue, &member, json!({ "body": "Ship it" })).await;
    let log: Value = app
        .get(format!("{base}/deliveries"))
        .acting_as(&admin)
        .await
        .assert_ok()
        .json();
    assert_eq!(log["items"].as_array().map(Vec::len), Some(1));
    assert!(log["items"][0].get("body").is_none() && log["page"]["next_cursor"].is_null());
    let delivery_url = format!(
        "{base}/deliveries/{}",
        log["items"][0]["delivery_id"].as_str().expect("an id")
    );
    app.post(format!("{delivery_url}/resend"))
        .acting_as(&admin)
        .await
        .assert_no_content();
    app.post(format!("{base}/test"))
        .acting_as(&admin)
        .await
        .assert_no_content();

    let requests = receiver.requests();
    assert_eq!(requests.len(), 3);
    assert_eq!(requests[0].1, requests[1].1);
    assert_eq!(requests[0].0["idempotency-key"], requests[1].0["idempotency-key"]);
    assert_eq!(requests[2].0["denrei-event"], "webhook.test");
    let opened: Value = app.get(delivery_url).acting_as(&admin).await.assert_ok().json();
    assert_eq!(opened["body"], requests[0].1);
    let body: Value = serde_json::from_str(&requests[0].1).expect("json");
    assert_eq!(body["comment"]["body"], "Ship it");
    assert_eq!(body["issue"]["title"], "Pay");
}

// GIVEN a delivery whose job was lost, and one that is a week old
// WHEN the minute task and the daily cleanup run
// THEN the lost one is queued again, and only the old one is deleted
#[laravel::test]
async fn a_lost_job_is_queued_again_and_old_deliveries_go(app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    let project = a_project(&app, "acme", &member, "PAY").await;
    a_webhook(&workspace, &member, "https://example.com", &["issue.created"]).await;

    an_issue(&app, "acme", &project, &member, "Old").await;
    app.travel(8.days());
    an_issue(&app, "acme", &project, &member, "New").await;
    delete_old_deliveries().await.expect("a cleanup");
    assert_eq!(deliveries().await.len(), 1);
    requeue_lost_deliveries().await.expect("a run");
    queue.assert_pushed_times::<SendWebhook>(2);

    app.travel(3.minutes());
    requeue_lost_deliveries().await.expect("a run");
    queue.assert_pushed_times::<SendWebhook>(3);
}

// GIVEN a webhook for new pages
// WHEN a page is created in a transaction that is rolled back
// THEN no delivery is left and no job is queued
#[laravel::test]
async fn a_rolled_back_change_sends_nothing(_app: Application) {
    let queue = queue::fake();
    let (workspace, member) = a_workspace_with_member().await;
    a_webhook(&workspace, &member, "https://example.com", &["page.created"]).await;

    let rolled_back: laravel::Result<()> = db::transaction(async |_| {
        let input = NewPage {
            parent_id: None,
            project_id: None,
            title: Some("Runbook".to_owned()),
            body: None,
            icon: None,
        };
        create_page(workspace.id, member.id, input, false, &ProjectScope::All).await?;
        assert_eq!(deliveries().await.len(), 1);

        Err(laravel::abort(409))
    })
    .await;

    assert!(rolled_back.is_err());
    assert!(deliveries().await.is_empty());
    queue.assert_nothing_pushed();
}

// GIVEN a delivery that waits, in a workspace that is then deleted
// WHEN its job runs
// THEN nothing is sent and the delivery is failed
#[laravel::test(app = app_allowing_private_urls)]
async fn a_deleted_workspace_sends_nothing(app: Application) {
    let _queue = queue::fake();
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let receiver = Receiver::answering(&[]).await;
    a_webhook(&workspace, &owner, &receiver.url, &["issue.created"]).await;
    an_issue(&app, "acme", &project, &owner, "One").await;
    let delivery_id = deliveries().await.pop().expect("a delivery").id;
    app.delete("/api/workspaces/acme")
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.job(SendWebhook {
        delivery_id,
        earlier_attempts: 0,
    })
    .attempt(1)
    .await
    .assert_succeeded();

    assert!(receiver.requests().is_empty());
    let ended = deliveries().await.pop().expect("a delivery");
    assert_eq!(ended.state, WebhookDeliveryState::Failed);
}
