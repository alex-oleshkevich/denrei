use app::actions::inference::infer;
use app::models::AiProvider;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use laravel::model::create;
use laravel::str::uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::common::http::app_allowing_private_urls;
use crate::common::roster::{a_user, a_workspace, join};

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
// AND a member can list models only after an assistant uses the provider; another workspace cannot.
#[laravel::test(app = app_allowing_private_urls)]
async fn members_list_models_only_for_a_configured_assistant(app: Application) {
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
    let mut provider_ids = Vec::new();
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
        provider_ids.push(provider.id);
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
    app.get(&urls[0]).acting_as(&member).await.assert_not_found();
    app.post("/api/workspaces/acme/agents")
        .acting_as(&owner)
        .json(json!({"name":"Analyst", "provider_id":provider_ids[0], "model":"alpha-1"}))
        .await
        .assert_created();
    app.get(&urls[0]).acting_as(&member).await.assert_ok();
    app.get(urls[0].replace("/acme/", "/beta/"))
        .acting_as(&owner)
        .await
        .assert_not_found();
}
