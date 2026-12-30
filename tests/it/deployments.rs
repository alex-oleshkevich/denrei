use crate::common::http;
use crate::common::mcp;
use crate::common::roster;

use app::models::{
    CodeHost, CodeHostKind, CodeHostState, PullRequest, PullRequestIssue, PullRequestState, Repository, User, Webhook,
    WebhookDelivery, Workspace,
};
use http::{a_project, an_api_key, an_issue};
use laravel::db::Json;
use laravel::model::create;
use laravel::queue;
use laravel::testing::prelude::*;
use mcp::{failure_text, tool};
use roster::{a_user, a_workspace, join};
use serde_json::{Value, json};

struct Site {
    app: Application,
    owner: User,
    workspace: Workspace,
    project: Value,
    path: String,
    key: String,
}

async fn a_site(app: Application) -> Site {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "WEB").await;
    let project_id = project["project_id"].as_str().expect("project id");
    let path = format!("/api/workspaces/acme/projects/{project_id}");
    let key = an_api_key(&app, &owner, "write").await;

    Site {
        app,
        owner,
        workspace,
        project,
        path,
        key,
    }
}

impl Site {
    async fn environment(&self, name: &str) -> Value {
        self.app
            .post(format!("{}/environments", self.path))
            .json(json!({ "name": name }))
            .acting_as(&self.owner)
            .await
            .assert_created()
            .json()
    }

    async fn environments(&self) -> Value {
        self.app
            .get(format!("{}/environments", self.path))
            .token(&self.key)
            .await
            .assert_ok()
            .json()
    }

    async fn report(&self, body: Value) -> Value {
        self.app
            .post(format!("{}/deployments", self.path))
            .json(body)
            .token(&self.key)
            .await
            .assert_created()
            .json()
    }

    fn deployment(&self, deployment: &Value) -> String {
        let deployment_id = deployment["deployment_id"].as_str().expect("deployment id");
        format!("{}/deployments/{deployment_id}", self.path)
    }

    async fn progress(&self, deployment: &Value, body: Value, status: u16) -> Value {
        self.app
            .patch(self.deployment(deployment))
            .json(body)
            .token(&self.key)
            .await
            .assert_status(status)
            .json()
    }

    async fn issue_environments(&self, key: &str) -> Value {
        self.app
            .get(format!("/api/workspaces/acme/issues/{key}/environments"))
            .token(&self.key)
            .await
            .assert_ok()
            .json()
    }
}

// GIVEN a permanent environment Staging
// WHEN a script reports running for "staging", then succeeded twice
// THEN one deployment has a start and an end, and Staging has the reported address
#[laravel::test]
async fn a_reported_deploy_is_kept_with_its_start_and_end(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;
    let running = site
        .report(json!({ "environment": "staging", "status": "running" }))
        .await;
    assert!(running["started_at"].is_string());
    assert!(running["finished_at"].is_null());

    let succeeded = json!({ "status": "succeeded", "url": "https://staging.example.com" });
    site.progress(&running, succeeded.clone(), 200).await;
    site.progress(&running, succeeded, 200).await;
    site.progress(&running, json!({ "status": "failed" }), 409).await;

    let environments = site.environments().await;
    assert_eq!(environments[0]["url"], "https://staging.example.com");
    assert_eq!(
        environments[0]["live_deployment"]["deployment_id"],
        running["deployment_id"]
    );
    assert!(environments[0]["live_deployment"]["finished_at"].is_string());
    let page = site
        .app
        .get(format!("{}/deployments", site.path))
        .token(&site.key)
        .await
        .assert_ok()
        .json();
    assert_eq!(page["deployments"].as_array().expect("deployments").len(), 1);
}

// GIVEN a permanent environment Staging
// WHEN a report names Stagin without a pull request
// THEN the reply is 422 and lists Staging
#[laravel::test]
async fn an_unknown_environment_is_refused_with_the_names(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;

    let reply = site
        .app
        .post(format!("{}/deployments", site.path))
        .json(json!({ "environment": "Stagin", "status": "running" }))
        .token(&site.key)
        .await
        .assert_unprocessable()
        .json();

    assert!(reply.to_string().contains("Valid: Staging."), "{reply}");
}

// GIVEN a preview that was reported before Denrei knew its pull request
// WHEN the pull request of WEB-1 arrives
// THEN WEB-1 shows the preview, and the preview shows WEB-1
// AND a PAY-only key that reads PAY-1 of the same pull request does not see the WEB preview
#[laravel::test]
async fn a_preview_shows_on_the_issue_of_its_pull_request(app: Application) {
    let site = a_site(app).await;
    let issue = an_issue(&site.app, "acme", &site.project, &site.owner, "Checkout").await;
    site.report(json!({
        "environment": "pr-97",
        "pull_request": "https://github.com/Acme/Shop/pull/97/",
        "status": "running",
    }))
    .await;
    assert_eq!(site.issue_environments("WEB-1").await, json!([]));

    let workspace_id = a_workspace_id().await;
    let code_host = create!(CodeHost {
        workspace_id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: "1",
        account_name: "acme",
        installation_id: "1",
    })
    .await
    .expect("a code host");
    let repository = create!(Repository {
        workspace_id,
        code_host_id: code_host.id,
        host_repository_id: 1,
        path: "acme/shop",
    })
    .await
    .expect("a repository");
    let pull_request = create!(PullRequest {
        workspace_id,
        repository_id: repository.id,
        number: 97,
        title: "WEB-1 Checkout",
        state: PullRequestState::Open,
        checks: None,
        head_sha: "c116569",
    })
    .await
    .expect("a pull request");
    let pay = a_project(&site.app, "acme", &site.owner, "PAY").await;
    let pay_issue = an_issue(&site.app, "acme", &pay, &site.owner, "Invoice").await;
    for linked in [&issue, &pay_issue] {
        let issue_id = linked["issue_id"].as_str().expect("an issue id");
        create!(PullRequestIssue {
            pull_request_id: pull_request.id,
            issue_id: issue_id.parse::<laravel::str::Uuid>().expect("a uuid"),
        })
        .await
        .expect("a link");
    }

    let environments = site.issue_environments("WEB-1").await;
    assert_eq!(environments[0]["name"], "pr-97");
    assert_eq!(environments[0]["latest_deployment"]["status"], "running");
    assert_eq!(site.environments().await[0]["issue"]["issue_key"], "WEB-1");
    let limited = a_pay_key(&site, &pay).await;
    let hidden = site
        .app
        .get("/api/workspaces/acme/issues/PAY-1/environments")
        .token(&limited)
        .await
        .assert_ok()
        .json();
    assert_eq!(hidden, json!([]));
}

async fn a_pay_key(site: &Site, pay: &Value) -> String {
    site.app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "PAY only", "scope": "write", "project_ids": [pay["project_id"]] }))
        .acting_as(&site.owner)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned()
}

async fn a_workspace_id() -> laravel::str::Uuid {
    app::models::Workspace::first_where(app::models::Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("the workspace")
        .id
}

// GIVEN a preview pr-97 and a permanent environment Staging
// WHEN another pull request reports pr-97 as running and removed, pr-97 is then removed twice, and Staging once
// THEN the other pull request gets 422 both times, both pr-97 reports succeed, and Staging gets 422 and stays
#[laravel::test]
async fn a_preview_keeps_its_pull_request_until_it_is_removed(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;
    let pull_request = "https://github.com/acme/shop/pull/97";
    site.report(json!({ "environment": "pr-97", "pull_request": pull_request, "status": "running" }))
        .await;
    let deployments = format!("{}/deployments", site.path);

    let other_pull_request = "https://github.com/acme/api/pull/97";
    for status in ["running", "removed"] {
        site.app
            .post(&deployments)
            .json(json!({ "environment": "pr-97", "pull_request": other_pull_request, "status": status }))
            .token(&site.key)
            .await
            .assert_unprocessable();
    }
    for _ in 0..2 {
        site.app
            .post(&deployments)
            .json(json!({ "environment": "pr-97", "status": "removed" }))
            .token(&site.key)
            .await
            .assert_no_content();
    }
    site.app
        .post(&deployments)
        .json(json!({ "environment": "Staging", "status": "removed" }))
        .token(&site.key)
        .await
        .assert_unprocessable();

    let environments = site.environments().await;
    assert_eq!(environments.as_array().expect("environments").len(), 1);
    assert_eq!(environments[0]["name"], "Staging");
}

// GIVEN a running deployment to Staging
// WHEN a newer one is reported
// THEN the older one is canceled and its next report gets 409
#[laravel::test]
async fn a_newer_deployment_replaces_the_active_one(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;
    let older = site
        .report(json!({ "environment": "Staging", "status": "running" }))
        .await;
    site.report(json!({ "environment": "Staging", "status": "running" }))
        .await;

    let refused = site.progress(&older, json!({ "status": "succeeded" }), 409).await;

    assert!(
        refused.to_string().contains("A newer deployment replaced this one."),
        "{refused}"
    );
    let older = site
        .app
        .get(site.deployment(&older))
        .token(&site.key)
        .await
        .assert_ok()
        .json();
    assert_eq!(older["status"], "canceled");
    assert!(older["finished_at"].is_string());
}

// GIVEN commit a with WEB-1 and then commit b with WEB-2 in Production
// WHEN a failed report names WEB-3, and then commit a succeeds again
// THEN WEB-3 was never there, and WEB-2 is not there any more
#[laravel::test]
async fn issues_arrive_on_success_and_leave_on_rollback(app: Application) {
    let site = a_site(app).await;
    site.environment("Production").await;
    for title in ["One", "Two", "Three"] {
        an_issue(&site.app, "acme", &site.project, &site.owner, title).await;
    }
    let deploy = async |sha: &str, status: &str, issue: &str| {
        site.report(json!({
            "environment": "Production", "status": status, "sha": sha, "issues": [issue, "WEB-999"],
        }))
        .await
    };

    let first = deploy("aaaaaaa", "succeeded", "web-1").await;
    let second = deploy("bbbbbbb", "succeeded", "WEB-2").await;
    deploy("ccccccc", "failed", "WEB-3").await;
    assert_eq!(first["issues"][0]["issue_key"], "WEB-1");
    assert_eq!(site.issue_environments("WEB-2").await[0]["name"], "Production");
    assert_eq!(site.issue_environments("WEB-3").await, json!([]));

    deploy("aaaaaaa", "succeeded", "WEB-1").await;
    assert_eq!(site.issue_environments("WEB-1").await[0]["name"], "Production");
    assert_eq!(site.issue_environments("WEB-2").await, json!([]));

    let history = site
        .app
        .get(site.deployment(&second))
        .token(&site.key)
        .await
        .assert_ok()
        .json();
    assert_eq!(history["issues"][0]["issue_key"], "WEB-2");
}

// GIVEN a deployment in WEB
// WHEN a key limited to PAY, a member of another workspace and a read-only key use it
// THEN the first two get 404 and the read-only key cannot report
#[laravel::test]
async fn deployments_stay_inside_the_workspace_and_the_key_scope(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;
    let deployment = site
        .report(json!({ "environment": "Staging", "status": "running" }))
        .await;
    an_issue(&site.app, "acme", &site.project, &site.owner, "One").await;
    let pay = a_project(&site.app, "acme", &site.owner, "PAY").await;
    let limited = a_pay_key(&site, &pay).await;
    let path = site.deployment(&deployment);

    for url in [
        &path,
        &format!("{}/environments", site.path),
        &format!("{}/deployments", site.path),
        &"/api/workspaces/acme/issues/WEB-1/environments".to_owned(),
    ] {
        site.app.get(url).token(&limited).await.assert_not_found();
    }
    site.app
        .patch(&path)
        .json(json!({ "status": "failed" }))
        .token(&limited)
        .await
        .assert_not_found();

    for (name, arguments) in [
        (
            "deployment_get",
            json!({ "deployment_id": deployment["deployment_id"] }),
        ),
        (
            "deployment_report",
            json!({ "deployment_id": deployment["deployment_id"], "status": "failed" }),
        ),
    ] {
        assert_eq!(
            failure_text(&tool(&site.app, &limited, name, arguments).await),
            "Not found."
        );
    }

    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "globex").await;
    site.app.get(&path).acting_as(&outsider).await.assert_not_found();
    let pay_id = pay["project_id"].as_str().expect("project id");
    let through_pay = path.replace(site.project["project_id"].as_str().expect("project id"), pay_id);
    site.app.get(through_pay).token(&site.key).await.assert_not_found();

    let read_only = an_api_key(&site.app, &site.owner, "read").await;
    site.app.get(&path).token(&read_only).await.assert_ok();
    site.app
        .patch(&path)
        .json(json!({ "status": "failed" }))
        .token(&read_only)
        .await
        .assert_forbidden();
}

// GIVEN the write key of the owner and the session of a plain member
// WHEN each creates, edits or deletes an environment
// THEN each gets 403
#[laravel::test]
async fn only_a_person_who_manages_the_workspace_manages_environments(app: Application) {
    let site = a_site(app).await;
    let environment = site.environment("Staging").await;
    let environments = format!("{}/environments", site.path);
    let path = format!(
        "{environments}/{}",
        environment["environment_id"].as_str().expect("environment id")
    );
    let member = a_user("member@example.com").await;
    join(&site.workspace, &member, "member").await;
    let input = json!({ "name": "Production" });
    let requests = || {
        [
            site.app.post(&environments).json(&input),
            site.app.patch(&path).json(&input),
            site.app.delete(&path),
        ]
    };

    for request in requests() {
        request.token(&site.key).await.assert_forbidden();
    }
    for request in requests() {
        request.acting_as(&member).await.assert_forbidden();
    }
}

// GIVEN a permanent environment Staging
// WHEN a report carries a javascript: address
// THEN the reply is 422
#[laravel::test]
async fn an_address_that_is_not_http_is_refused(app: Application) {
    let site = a_site(app).await;
    site.environment("Staging").await;

    site.app
        .post(format!("{}/deployments", site.path))
        .json(json!({ "environment": "Staging", "status": "succeeded", "url": "javascript:alert(1)" }))
        .token(&site.key)
        .await
        .assert_unprocessable();
}

async fn a_webhook(site: &Site, name: &str, all_projects: bool) -> Webhook {
    create!(Webhook {
        workspace_id: site.workspace.id,
        name,
        url: "https://example.com",
        secret: "whsec_test".to_owned(),
        events: Json(vec!["*".to_owned()]),
        all_projects,
        created_by: site.owner.id,
    })
    .await
    .expect("a webhook")
}

// GIVEN a webhook for every event, and one for no project
// WHEN a preview is reported as running, succeeded twice and removed
// THEN the first webhook gets one message for each step, with the environment and its pull request
// AND the second gets none
#[laravel::test]
async fn each_step_of_a_preview_reaches_the_webhook_of_its_project(app: Application) {
    let _queue = queue::fake();
    let site = a_site(app).await;
    let webhook = a_webhook(&site, "Previews", true).await;
    a_webhook(&site, "Other projects", false).await;
    let pull_request = "https://github.com/acme/shop/pull/97";

    let running = site
        .report(json!({ "environment": "pr-97", "pull_request": pull_request, "status": "running" }))
        .await;
    let succeeded = json!({ "status": "succeeded", "url": "https://pr-97.example.com" });
    site.progress(&running, succeeded.clone(), 200).await;
    site.progress(&running, succeeded, 200).await;
    site.app
        .post(format!("{}/deployments", site.path))
        .json(json!({ "environment": "pr-97", "status": "removed" }))
        .token(&site.key)
        .await
        .assert_no_content();

    let deliveries = WebhookDelivery::query()
        .order_by(WebhookDelivery::created_at.asc())
        .get()
        .await
        .expect("the deliveries");
    let events: Vec<&str> = deliveries.iter().map(|delivery| delivery.event.as_str()).collect();
    assert_eq!(
        events,
        ["deployment.started", "deployment.succeeded", "environment.deleted"]
    );
    for delivery in &deliveries {
        assert_eq!(delivery.webhook_id, webhook.id);
        let body: Value = serde_json::from_str(delivery.body.as_ref().expect("a body")).expect("json");
        assert_eq!(body["id"], json!(delivery.id));
        assert_eq!(body["project"]["key"], "WEB");
        assert_eq!(body["environment"]["name"], "pr-97");
        assert_eq!(body["environment"]["pull_request_url"], pull_request);
    }
}
