use app::models::{CodeHost, CodeHostKind, CodeHostState, Repository, User, Workspace};
use laravel::http::client::{self, HttpFake};
use laravel::model::create;
use laravel::testing::prelude::*;
use serde_json::{Value, json};

use crate::common::http;
use crate::common::mcp::tool;
use crate::common::roster;

use http::{a_project, an_api_key};
use roster::{a_user, a_workspace, join};

pub fn configured_app() -> Application {
    app::testing::configure()
        .with_envs([
            ("AUTH_MODE", "password"),
            ("GITHUB_APP_ID", "42"),
            // This public fixture signs JWTs for the fake GitHub server only.
            (
                "GITHUB_APP_PRIVATE_KEY",
                include_str!("fixtures/github_app_signing_key.txt").trim(),
            ),
        ])
        .create()
}

fn github() -> HttpFake {
    let expires_at = laravel::now().plus(1.hour()).timestamp();

    client::fake()
        .prevent_stray_requests()
        .with(
            "api.github.com/app/installations/101/access_tokens",
            json!({ "token": "fixture-token", "expires_at": expires_at }),
        )
        .with(
            "api.github.com/installation/repositories?*",
            json!({ "total_count": 1, "repositories": [{ "id": 201, "full_name": "acme/api" }] }),
        )
}

async fn owned_workspace() -> (Workspace, User, CodeHost) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let host = create!(CodeHost {
        workspace_id: workspace.id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: "101",
        account_name: "acme",
        installation_id: "101",
    })
    .await
    .expect("a code host");

    (workspace, owner, host)
}

fn repositories_url(project: &Value) -> String {
    format!(
        "/api/workspaces/acme/projects/{}/repositories",
        project["project_id"].as_str().expect("a project id")
    )
}

// GIVEN a workspace with an active GitHub host that lists acme/api
// WHEN the owner links it to a project and then unlinks it
// THEN the project lists acme/api while linked and nothing afterwards
// AND the repository row stays
#[laravel::test(app = configured_app)]
async fn an_owner_links_and_unlinks_a_repository(app: Application) {
    let (_, owner, host) = owned_workspace().await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let _github = github();
    let url = repositories_url(&project);

    app.get(format!("{url}/available"))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.path", "acme/api")
        .assert_json_path("0.project_id", Value::Null);
    let linked = app
        .post(&url)
        .acting_as(&owner)
        .json(json!({ "code_host_id": host.id, "host_repository_id": 201 }))
        .await
        .assert_created()
        .json();
    let repository_id = linked["repositories"][0]["repository_id"]
        .as_str()
        .expect("a repository id");
    app.get("/api/workspaces/acme/projects")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.repositories.0.path", "acme/api");

    let key = an_api_key(&app, &owner, "read").await;
    let detail = tool(&app, &key, "project_get", json!({ "project": "PAY" })).await;
    assert_eq!(detail["structuredContent"]["repositories"], linked["repositories"]);

    app.delete(format!("{url}/{repository_id}"))
        .acting_as(&owner)
        .await
        .assert_no_content();

    app.get("/api/workspaces/acme/projects")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.repositories", json!([]));
    let row = Repository::query().first().await.expect("a query").expect("a row");
    assert_eq!(row.project_id, None);
}

// GIVEN a plain member and an owner's API key
// WHEN either lists, links or unlinks a project's repositories
// THEN every reply is 403
#[laravel::test(app = configured_app)]
async fn only_an_owner_or_admin_in_person_manages_repositories(app: Application) {
    let (workspace, owner, host) = owned_workspace().await;
    let member = a_user("member@example.com").await;
    join(&workspace, &member, "member").await;
    let project = a_project(&app, "acme", &owner, "PAY").await;
    let key = an_api_key(&app, &owner, "write").await;
    let url = repositories_url(&project);
    let available = format!("{url}/available");
    let one = format!("{url}/{}", host.id);
    let body = json!({ "code_host_id": host.id, "host_repository_id": 201 });

    app.get(&available).acting_as(&member).await.assert_forbidden();
    app.post(&url).acting_as(&member).json(&body).await.assert_forbidden();
    app.delete(&one).acting_as(&member).await.assert_forbidden();
    app.get(&available).token(&key).await.assert_forbidden();
    app.post(&url).token(&key).json(&body).await.assert_forbidden();
    app.delete(&one).token(&key).await.assert_forbidden();
}

// GIVEN acme/api linked to the project OCTO
// WHEN the owner links an id GitHub does not list, or links acme/api to another project
// THEN both replies are 422 on host_repository_id, the second naming that project
#[laravel::test(app = configured_app)]
async fn an_unlisted_or_taken_repository_is_refused(app: Application) {
    let (_, owner, host) = owned_workspace().await;
    let holder = a_project(&app, "acme", &owner, "OCTO").await;
    let other = a_project(&app, "acme", &owner, "PAY").await;
    let _github = github();
    app.post(repositories_url(&holder))
        .acting_as(&owner)
        .json(json!({ "code_host_id": host.id, "host_repository_id": 201 }))
        .await
        .assert_created();

    for (host_repository_id, message) in [
        (999, "GitHub does not give Denrei access to this repository."),
        (201, "This repository already belongs to the project Payments."),
    ] {
        app.post(repositories_url(&other))
            .acting_as(&owner)
            .json(json!({ "code_host_id": host.id, "host_repository_id": host_repository_id }))
            .await
            .assert_status(422)
            .assert_json_path("errors.host_repository_id.0", message);
    }
}
