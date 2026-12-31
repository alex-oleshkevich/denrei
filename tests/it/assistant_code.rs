use app::actions::assistant_code;
use app::jobs::assistant::RunAssistant;
use app::models::{AgentSession, CodeHost, CodeHostKind, CodeHostState, Repository, SessionEntry, User, Workspace};
use axum::routing::post;
use axum::{Json, Router};
use laravel::db;
use laravel::http::client;
use laravel::model::create;
use laravel::queue;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::agent_sessions::an_assistant;
use crate::common::http::{a_project, app_allowing_private_urls};
use crate::common::roster::{a_user, a_workspace, join};
use crate::project_repositories::configured_app;

const REPOSITORY_TOOLS: [&str; 6] = [
    "repository_search",
    "repository_tree",
    "repository_read",
    "repository_commits",
    "repository_pull_requests",
    "repository_pull_request",
];

async fn a_code_host(workspace: &Workspace, installation_id: &str) -> CodeHost {
    create!(CodeHost {
        workspace_id: workspace.id,
        kind: CodeHostKind::Github,
        state: CodeHostState::Active,
        account_id: installation_id,
        account_name: installation_id,
        installation_id,
    })
    .await
    .expect("a code host")
}

async fn a_repository(host: &CodeHost, project: &Value, host_repository_id: i64, path: &str) -> Uuid {
    let project_id: Uuid = project["project_id"]
        .as_str()
        .expect("a project id")
        .parse()
        .expect("a uuid");
    create!(Repository {
        workspace_id: host.workspace_id,
        code_host_id: host.id,
        host_repository_id,
        path,
        project_id,
    })
    .await
    .expect("a repository")
    .id
}

async fn a_chat(app: &Application, user: &User, agent: &Value, project: Option<&Value>) -> (AgentSession, Uuid) {
    let started: Value = app
        .post("/api/workspaces/acme/sessions")
        .acting_as(user)
        .json(json!({
            "text": "Read the code",
            "file_ids": [],
            "agent_id": agent["user_id"],
            "project_id": project.map(|project| &project["project_id"]),
        }))
        .await
        .assert_created()
        .json();
    let session_id: Uuid = started["session_id"]
        .as_str()
        .expect("a session id")
        .parse()
        .expect("a uuid");
    let session = AgentSession::find_or_fail(session_id).await.expect("a session");
    let prompt = SessionEntry::first_where(SessionEntry::session_id.eq(session_id))
        .await
        .expect("a query")
        .expect("a prompt");

    (session, prompt.id)
}

async fn listed_paths(chat: &(AgentSession, Uuid)) -> Vec<String> {
    let listed = assistant_code::call(&chat.0, chat.1, "repository_list", json!({}))
        .await
        .expect("a list");

    listed
        .as_array()
        .expect("repositories")
        .iter()
        .map(|repository| repository["path"].as_str().expect("a path").to_owned())
        .collect()
}

async fn is_refused(chat: &(AgentSession, Uuid), name: &str, arguments: Value) -> bool {
    assistant_code::call(&chat.0, chat.1, name, arguments).await.is_err()
}

// Code tools stay inside the chat's scope.
// GIVEN repositories in two projects of "acme" and one in "globex"
// WHEN a chat without a project and a chat of PAY use the code tools
// THEN the first lists both of acme, the second only PAY's
// AND every tool refuses a repository outside that list, a ref that is another expression,
// and a chat whose author left the workspace, all without asking GitHub
#[laravel::test(app = configured_app)]
async fn code_tools_stay_inside_the_chats_workspace_and_project(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let grace = a_user("grace@example.com").await;
    join(&acme, &grace, "member").await;
    let bob = a_user("bob@example.com").await;
    let globex = a_workspace(&bob, "globex").await;
    let pay = a_project(&app, "acme", &ada, "PAY").await;
    let ops = a_project(&app, "acme", &ada, "OPS").await;
    let glo = a_project(&app, "globex", &bob, "GLO").await;
    let host = a_code_host(&acme, "101").await;
    let api = a_repository(&host, &pay, 201, "acme/api").await;
    let infra = a_repository(&host, &ops, 202, "acme/infra").await;
    let foreign = a_repository(&a_code_host(&globex, "303").await, &glo, 301, "globex/app").await;
    let agent = an_assistant(&app, &ada, "https://example.com/v1").await;
    let anywhere = a_chat(&app, &ada, &agent, None).await;
    let in_pay = a_chat(&app, &ada, &agent, Some(&pay)).await;
    let by_grace = a_chat(&app, &grace, &agent, None).await;
    let github = client::fake().prevent_stray_requests();

    assert_eq!(listed_paths(&anywhere).await, ["acme/api", "acme/infra"]);
    assert_eq!(listed_paths(&in_pay).await, ["acme/api"]);
    for name in REPOSITORY_TOOLS {
        for (chat, repository_id) in [(&anywhere, foreign), (&in_pay, infra)] {
            let arguments = json!({"repository_id":repository_id,"path":"","query":"secret","number":1});
            assert!(is_refused(chat, name, arguments).await, "{name}");
        }
    }
    let other_expression = json!({"repository_id":api,"path":"src","ref":"main:secrets"});
    assert!(is_refused(&in_pay, "repository_read", other_expression).await);
    let grace_id = grace.id;
    db::query!("UPDATE workspace_members SET removed_at = now() WHERE user_id = {grace_id}")
        .statement()
        .await
        .expect("a removed member");
    assert!(is_refused(&by_grace, "repository_list", json!({})).await);
    github.assert_nothing_sent();
}

// A search cannot leave its repository.
// GIVEN a query that names another repository
// WHEN the assistant searches acme/api and GitHub also answers with a match from elsewhere
// THEN the query reaches GitHub as quoted words, limited to acme/api
// AND only the match of acme/api comes back
#[laravel::test(app = configured_app)]
async fn a_code_search_cannot_leave_its_repository(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let pay = a_project(&app, "acme", &ada, "PAY").await;
    let api = a_repository(&a_code_host(&acme, "101").await, &pay, 201, "acme/api").await;
    let agent = an_assistant(&app, &ada, "https://example.com/v1").await;
    let chat = a_chat(&app, &ada, &agent, Some(&pay)).await;
    let expires_at = laravel::now().plus(1.hour()).timestamp();
    let found = |path: &str, repository_id: i64| json!({"path":path,"repository":{"id":repository_id},"text_matches":[{"fragment":"secret"}]});
    let github = client::fake()
        .prevent_stray_requests()
        .with(
            "api.github.com/app/installations/101/access_tokens",
            json!({ "token": "fixture-token", "expires_at": expires_at }),
        )
        .with(
            "api.github.com/search/code?*",
            json!({ "items": [found("src/pay.rs", 201), found("src/private.rs", 999)] }),
        );

    let arguments = json!({"repository_id":api,"query":"repo:other/x \"secret"});
    let matches = assistant_code::call(&chat.0, chat.1, "repository_search", arguments)
        .await
        .expect("matches");

    assert_eq!(
        matches,
        json!([{"path":"src/pay.rs","text_matches":[{"fragment":"secret"}]}])
    );
    github.assert_sent(|request| {
        request.url()
            == "https://api.github.com/search/code?q=%22repo%3Aother%2Fx%22+%22secret%22+repo%3Aacme%2Fapi&per_page=20"
    });
}

// Without the permission to send code to the provider, the assistant has no code tool.
// GIVEN an Assistant that may not read code
// WHEN its model calls repository_list anyway
// THEN no code tool was offered and the turn fails for access
#[laravel::test(app = app_allowing_private_urls)]
async fn without_the_code_permission_every_code_tool_is_refused(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |Json(request): Json<Value>| async move {
        let tools = request["tools"].as_array().expect("tools");
        assert!(!tools.iter().any(|tool| {
            tool["function"]["name"]
                .as_str()
                .is_some_and(|name| name.starts_with("repository_"))
        }));
        let call =
            json!({"index":0,"id":"call_1","type":"function","function":{"name":"repository_list","arguments":"{}"}});
        let event = json!({"choices":[{"delta":{"tool_calls":[call]}}]});
        format!("data: {event}\n\ndata: [DONE]\n\n")
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let agent = an_assistant(&app, &ada, &base).await;
    let chat = a_chat(&app, &ada, &agent, None).await;

    RunAssistant {
        workspace_id: acme.id,
        session_id: chat.0.id,
    }
    .handle()
    .await
    .expect("the assistant turn");

    let detail: Value = app
        .get(format!("/api/workspaces/acme/sessions/{}", chat.0.id))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["entries"][1]["provider_error"], "access");
}
