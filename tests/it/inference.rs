use std::sync::Arc;
use std::time::Duration;

use app::actions::inference::infer;
use app::models::{AiProvider, User};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use laravel::db;
use laravel::model::create;
use laravel::str::{Uuid, uuid};
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::Barrier;

use crate::common::http::app_allowing_private_urls;
use crate::common::roster::{a_user, a_workspace, join, join_disabled, last_sync_id};

const CATALOG: &str = "/api/workspaces/acme/assistant/models";

// Anthropic receives a complete turn after the history window cuts off an old request.
// GIVEN an orphaned reply and two tool results
// WHEN the assistant continues the conversation
// THEN the first role is user and one message contains both results
// AND the streamed reply and token counts reach the caller.
#[laravel::test(app = app_allowing_private_urls)]
async fn anthropic_continues_after_parallel_tools(_app: Application) {
    let owner = a_user("ada@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let provider = create!(AiProvider {
        workspace_id: workspace.id,
        name: "Local",
        kind: "anthropic_compatible",
        base_url: base,
        encrypted_api_key: uuid().to_string(),
    })
    .await
    .expect("a provider");
    let handler = |Json(request): Json<Value>| async move {
        let history = &request["messages"];
        assert_eq!(history[0]["role"], "user");
        assert_eq!(history.as_array().expect("messages").len(), 3);
        assert_eq!(history[2]["content"][0]["tool_use_id"], "a");
        assert_eq!(history[2]["content"][1]["tool_use_id"], "b");
        concat!(
            "data: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":5}}}\n\n",
            "data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"OK\"}}\n\n",
            "data: {\"type\":\"message_delta\",\"usage\":{\"output_tokens\":1}}\n\n",
            "data: {\"type\":\"message_stop\"}"
        )
    };
    let server = Router::new().route("/v1/messages", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let calls = ["a", "b"].map(|id| json!({"id":id,"function":{"name":"issue_list","arguments":"{}"}}));
    let messages = [
        json!({"role":"assistant","content":"Old reply"}),
        json!({"role":"user","content":"List issues"}),
        json!({"role":"assistant","tool_calls":calls}),
        json!({"role":"tool","tool_call_id":"a","content":"[]"}),
        json!({"role":"tool","tool_call_id":"b","content":"[]"}),
    ];
    let turn = infer(&provider, "analyst", None, &messages, &[], |_| async { Ok(()) })
        .await
        .expect("a reply");
    assert_eq!(turn.message["content"], "OK");
    assert_eq!((turn.input_tokens, turn.output_tokens), (5, 1));
}

// A manager picks from the provider's own models.
// GIVEN a provider that lists a named model, an unnamed one twice and one with a 101-character id
// WHEN the owner asks for its models
// THEN the two usable models arrive sorted by name, the unnamed one named by its id
// AND when the provider answers 401 the reply is 502, not 401
// AND a member, or an owner through another workspace, reads nothing.
#[laravel::test(app = app_allowing_private_urls)]
async fn only_a_manager_lists_the_models_of_a_provider(app: Application) {
    let owner = a_user("ada@example.com").await;
    let member = a_user("member@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    a_workspace(&owner, "beta").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let models = || async {
        Json(json!({"data":[
            {"id":"zeta"},
            {"id":"zeta"},
            {"id":"alpha-1","display_name":"Alpha"},
            {"id":"x".repeat(101)},
        ]}))
    };
    let server = Router::new()
        .route("/v1/models", get(models))
        .route("/refused/models", get(|| async { StatusCode::UNAUTHORIZED }));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let mut urls = Vec::new();
    for path in ["v1", "refused"] {
        let provider = create!(AiProvider {
            workspace_id: workspace.id,
            name: path,
            kind: "openai_compatible",
            base_url: format!("{base}/{path}"),
            encrypted_api_key: uuid().to_string(),
        })
        .await
        .expect("a provider");
        urls.push(format!("/api/workspaces/acme/ai-providers/{}/models", provider.id));
    }

    app.get(&urls[0])
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.id", "alpha-1")
        .assert_json_path("0.name", "Alpha")
        .assert_json_path("1.name", "zeta")
        .assert_json_missing_path("2");
    app.get(&urls[1]).acting_as(&owner).await.assert_status(502);
    app.get(&urls[0]).acting_as(&member).await.assert_forbidden();
    app.get(urls[0].replace("/acme/", "/beta/"))
        .acting_as(&owner)
        .await
        .assert_not_found();
}

async fn catalog_providers(workspace_id: Uuid) -> (String, Vec<Uuid>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let server = Router::new()
        .route(
            "/live/models",
            get(|| async { Json(json!({"data":[{"id":uuid().to_string()}]})) }),
        )
        .route("/refused/models", get(|| async { StatusCode::UNAUTHORIZED }));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let mut ids = Vec::new();
    for path in ["live", "refused"] {
        let provider = create!(AiProvider {
            workspace_id: workspace_id,
            name: path,
            kind: "openai_compatible",
            base_url: format!("{base}/{path}"),
            encrypted_api_key: uuid().to_string(),
        })
        .await
        .expect("a provider");
        ids.push(provider.id);
    }
    (base, ids)
}

async fn assert_shared_catalog(app: &Application, owner: &User, member: &User, disabled: &User, ids: &[Uuid]) -> Value {
    a_workspace(owner, "beta").await;
    app.get(CATALOG).acting_as(disabled).await.assert_not_found();
    app.get("/api/workspaces/beta/assistant/models")
        .acting_as(owner)
        .await
        .assert_exact_json(json!([]));
    let first = app.get(CATALOG).acting_as(member).await.assert_ok().json();
    let model = first[0]["models"][0]["id"].as_str().expect("a model");
    assert!(first[0]["cached_at"].is_string());
    assert_eq!(
        first,
        json!([
            {"provider_id":ids[0],"name":"live","kind":"openai_compatible","models":[{"id":model,"name":model}],
             "error":false,"cached_at":first[0]["cached_at"]},
            {"provider_id":ids[1],"name":"refused","kind":"openai_compatible","models":[],"error":true,"cached_at":null}
        ])
    );
    app.get(CATALOG)
        .acting_as(owner)
        .await
        .assert_json_path("0.models.0.id", model);
    first
}

fn assert_refreshed_group(first: &Value, forced: &Value) {
    assert!(forced["cached_at"].is_string());
    assert_eq!(forced["error"], false);
    let mut expected = first.clone();
    expected["models"] = forced["models"].clone();
    expected["cached_at"] = forced["cached_at"].clone();
    assert_eq!(*forced, expected);
    assert_ne!(forced["models"][0]["id"], first["models"][0]["id"]);
}

// GIVEN one connected provider and one that refuses requests
// WHEN an active member opens the Assistant picker and refreshes it
// THEN only safe fields reach members, and fresh models survive the other provider's failure.
#[laravel::test(app = app_allowing_private_urls)]
async fn active_members_can_read_and_refresh_the_shared_catalog(app: Application) {
    let owner = a_user("ada@example.com").await;
    let member = a_user("member@example.com").await;
    let disabled = a_user("disabled@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    join_disabled(&workspace, &disabled).await;
    let (base, ids) = catalog_providers(workspace.id).await;

    let first = assert_shared_catalog(&app, &owner, &member, &disabled, &ids).await;

    let id = ids[0];
    let provider = format!("/api/workspaces/acme/ai-providers/{id}");
    let refresh = format!("{provider}/models/refresh");
    app.post(&refresh).acting_as(&disabled).await.assert_not_found();
    app.post(refresh.replace("/acme/", "/beta/"))
        .acting_as(&owner)
        .await
        .assert_not_found();
    let before = last_sync_id(&workspace).await;
    let forced = app.post(&refresh).acting_as(&member).await.assert_ok().json();
    assert_refreshed_group(&first[0], &forced);
    assert_eq!(last_sync_id(&workspace).await, before + 1);
    let cached = app.get(CATALOG).acting_as(&member).await.assert_ok().json();
    assert_eq!(cached[0]["models"], forced["models"]);

    db::query!("UPDATE ai_providers SET models_cached_at = now() - interval '1 hour' WHERE id = {id}")
        .statement()
        .await
        .expect("expire the catalog");
    let expired = app.get(CATALOG).acting_as(&member).await.assert_ok().json();
    assert_ne!(expired[0]["models"], forced["models"]);
    app.put(format!("{provider}/key"))
        .json(json!({"api_key":uuid().to_string(),"base_url":format!("{base}/refused")}))
        .acting_as(&owner)
        .await
        .assert_no_content();
    let saved = AiProvider::find_or_fail(id).await.expect("a provider");
    assert!(saved.cached_models.is_none() && saved.models_cached_at.is_none());
    app.get(CATALOG)
        .acting_as(&member)
        .await
        .assert_json_path("0.error", true);
}

// GIVEN a model request in flight with the previous key
// WHEN the manager replaces the key before the provider replies
// THEN the previous account's models never enter the response or the cache.
#[laravel::test(app = app_allowing_private_urls)]
async fn key_rotation_discards_an_in_flight_catalog(app: Application) {
    let owner = a_user("ada@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let provider = create!(AiProvider {
        workspace_id: workspace.id,
        name: "Local",
        kind: "openai_compatible",
        base_url: format!("http://{}", listener.local_addr().expect("an address")),
        encrypted_api_key: uuid().to_string(),
    })
    .await
    .expect("a provider");
    let barrier = Arc::new(Barrier::new(2));
    let gate = barrier.clone();
    let server = Router::new().route(
        "/models",
        get(move || async move {
            gate.wait().await;
            gate.wait().await;
            Json(json!({"data":[{"id":"previous"}]}))
        }),
    );
    tokio::spawn(async move { axum::serve(listener, server).await });

    let rotate = async {
        barrier.wait().await;
        app.put(format!("/api/workspaces/acme/ai-providers/{}/key", provider.id))
            .json(json!({"api_key":uuid().to_string()}))
            .acting_as(&owner)
            .await
            .assert_no_content();
        barrier.wait().await;
    };
    let read = app.get(CATALOG).acting_as(&owner);
    let (response, ()) = tokio::time::timeout(Duration::from_secs(10), async { tokio::join!(read, rotate) })
        .await
        .expect("a concurrent key replacement");
    response.assert_ok().assert_json_path("0.models", json!([]));
    let saved = AiProvider::find_or_fail(provider.id).await.expect("a provider");
    assert!(saved.cached_models.is_none() && saved.models_cached_at.is_none());
}
