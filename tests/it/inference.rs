use app::actions::inference::infer;
use app::models::AiProvider;
use axum::routing::post;
use axum::{Json, Router};
use laravel::model::create;
use laravel::str::uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::common::http::app_allowing_private_urls;
use crate::common::roster::{a_user, a_workspace};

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
