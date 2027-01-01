use app::actions::inference::{infer, read_stream, send_with_search};
use app::models::AiProvider;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use denrei_client::guarded::guarded_client;
use laravel::model::create;
use laravel::str::uuid;
use laravel::testing::prelude::*;
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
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
    let turn = infer(&provider, "analyst", None, &messages, &[], &mut true, |_| async {
        Ok(())
    })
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

fn sse(events: &[Value]) -> String {
    events.iter().map(|event| format!("data: {event}\n\n")).collect()
}

// A web search does not become one of our tool calls, and its history goes back as it came.
// GIVEN an Anthropic stream with a search, its result, a cited text and a call of issue_list
// WHEN the turn is sent back with the tool's result, and the provider then pauses a new search
// THEN only issue_list is a tool call
// AND the history keeps the four blocks in order, with the search query, its result and the citation
// AND the paused turn says so
#[laravel::test(app = app_allowing_private_urls)]
async fn anthropic_replays_a_search_beside_our_tool_call(_app: Application) {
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
        let start = |index, block| json!({"type":"content_block_start","index":index,"content_block":block});
        let delta = |index, delta| json!({"type":"content_block_delta","index":index,"delta":delta});
        let stop = |reason| json!({"type":"message_delta","delta":{"stop_reason":reason},"usage":{"output_tokens":1}});
        let end = json!({"type":"message_stop"});
        let search = |id| json!({"type":"server_tool_use","id":id,"name":"web_search","input":{}});
        if history.as_array().expect("messages").len() == 1 {
            return sse(&[
                start(0, search("srvtoolu_1")),
                delta(0, json!({"type":"input_json_delta","partial_json":"{\"query\":"})),
                delta(0, json!({"type":"input_json_delta","partial_json":"\"denrei\"}"})),
                start(
                    1,
                    json!({"type":"web_search_tool_result","tool_use_id":"srvtoolu_1",
                        "content":[{"type":"web_search_result","encrypted_content":"sealed"}]}),
                ),
                start(2, json!({"type":"text","text":""})),
                delta(
                    2,
                    json!({"type":"citations_delta","citation":{"url":"https://example.com"}}),
                ),
                delta(2, json!({"type":"text_delta","text":"Found."})),
                start(
                    3,
                    json!({"type":"tool_use","id":"toolu_1","name":"issue_list","input":{}}),
                ),
                delta(3, json!({"type":"input_json_delta","partial_json":"{}"})),
                stop("tool_use"),
                end,
            ]);
        }
        let blocks = &history[1]["content"];
        let kinds: Vec<&str> = blocks
            .as_array()
            .expect("blocks")
            .iter()
            .filter_map(|block| block["type"].as_str())
            .collect();
        assert_eq!(kinds, ["server_tool_use", "web_search_tool_result", "text", "tool_use"]);
        assert_eq!(blocks[0]["input"]["query"], "denrei");
        assert_eq!(blocks[1]["content"][0]["encrypted_content"], "sealed");
        assert_eq!(blocks[2]["citations"][0]["url"], "https://example.com");
        assert_eq!(history[2]["content"][0]["tool_use_id"], "toolu_1");
        sse(&[start(0, search("srvtoolu_2")), stop("pause_turn"), end])
    };
    let server = Router::new().route("/v1/messages", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let mut messages = vec![json!({"role":"user","content":"What is new?"})];
    let turn = infer(&provider, "analyst", None, &messages, &[], &mut true, |_| async {
        Ok(())
    })
    .await
    .expect("a search and a call");
    let calls = turn.message["tool_calls"].as_array().expect("calls");
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0]["function"]["name"], "issue_list");
    assert_eq!(turn.message["content"], "Found.");
    messages.push(turn.message);
    messages.push(json!({"role":"tool","tool_call_id":"toolu_1","content":"[]"}));

    let paused = infer(&provider, "analyst", None, &messages, &[], &mut true, |_| async {
        Ok(())
    })
    .await
    .expect("a paused turn");
    assert!(paused.is_paused);
}

// GIVEN an OpenAI Responses stream and an OpenRouter chat stream, each with a web search
// WHEN they are read
// THEN each gives its text, and the search is not a tool call
// AND the Responses search item stays in the history
#[laravel::test(app = app_allowing_private_urls)]
async fn a_search_in_an_openai_or_openrouter_stream_is_not_a_tool_call(_app: Application) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let responses = || async {
        sse(&[
            json!({"type":"response.web_search_call.searching","output_index":0}),
            json!({"type":"response.output_text.delta","delta":"Found."}),
            json!({"type":"response.completed","response":{
                "output":[{"type":"web_search_call","id":"ws_1","status":"completed"}],
                "usage":{"input_tokens":2,"output_tokens":1}}}),
        ])
    };
    let chat = || async {
        sse(&[json!({"choices":[{
            "delta":{"content":"Found.","annotations":[{"type":"url_citation"}]},
            "finish_reason":"stop"}]})])
    };
    let server = Router::new()
        .route("/responses", post(responses))
        .route("/chat", post(chat));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let read = async |path: &str| {
        let client = guarded_client(true).expect("a client");
        let response = client.post(format!("{base}/{path}")).send().await.expect("a response");
        read_stream(response, |_| async { Ok(()) })
            .await
            .expect("a turn")
            .message
    };

    let responses = read("responses").await;
    let chat = read("chat").await;

    assert_eq!(responses["output"][0]["type"], "web_search_call");
    for message in [responses, chat] {
        assert_eq!(message["content"], "Found.");
        assert!(message["tool_calls"].is_null());
    }
}

// A provider that refuses web search still answers the turn.
// GIVEN a provider that replies 400 to a request with a web search tool
// WHEN two requests of a turn are sent
// THEN both are answered, with our own tool kept
// AND the search is tried only once
#[laravel::test(app = app_allowing_private_urls)]
async fn a_refused_web_search_is_dropped_for_the_rest_of_the_turn(_app: Application) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let url = format!("http://{}/turn", listener.local_addr().expect("an address"));
    let searches = Arc::new(AtomicUsize::new(0));
    let seen = searches.clone();
    let handler = move |Json(request): Json<Value>| async move {
        assert_eq!(request["tools"][0]["type"], "function");
        if request["tools"][1]["type"] == "web_search" {
            seen.fetch_add(1, Ordering::SeqCst);
            return StatusCode::BAD_REQUEST;
        }
        StatusCode::OK
    };
    let server = Router::new().route("/turn", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let client = guarded_client(true).expect("a client");
    let body = json!({"tools":[{"type":"function"}]});
    let mut can_search = true;
    for _ in 0..2 {
        let search = Some(json!({"type":"web_search"}));
        let response = send_with_search(client.post(&url), body.clone(), search, &mut can_search)
            .await
            .expect("a response");
        assert_eq!(response.status().as_u16(), 200);
    }

    assert_eq!(searches.load(Ordering::SeqCst), 1);
}
