use crate::common::roster;

use crate::common::http;

use crate::common::mcp;

use app::actions::connections::create_api_key;
use app::actions::web_search::{SearchFailure, search_web};
use app::jobs::assistant::RunAssistant;
use app::models::{SearchProvider, SearchProviderKind, SessionEntry, SessionEntryKind, User, WebSearch, Workspace};
use axum::routing::post;
use axum::{Json, Router};
use http::{an_api_key, app_allowing_private_urls};
use laravel::db;
use laravel::http::client;
use laravel::queue;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, failure_text, rpc, tool, tool_names};
use roster::{a_user, a_workspace, an_agent, join};
use serde_json::{Value, json};
use tokio::net::TcpListener;

const PROVIDERS: &str = "/api/workspaces/acme/search-providers";
const LIMIT: &str = "/api/workspaces/acme/search-limit";
const EXA: &str = "api.exa.ai/search";
const BRAVE: &str = "api.search.brave.com/res/v1/web/search*";

fn exa_reply() -> Value {
    json!({
        "results": [
            {
                "title": "Rust\nbook",
                "url": "https://doc.rust-lang.org/book",
                "highlights": ["Owner\u{200b}ship", "Borrowing"],
                "publishedDate": "2026-01-01T00:00:00.000Z",
            },
            { "title": "Trap", "url": "javascript:alert(1)", "highlights": [] },
            { "title": null, "url": "https://example.com/bare", "highlights": null, "publishedDate": null },
            { "title": "No link", "url": null },
            { "title": 42, "url": "https://example.com/odd" },
        ],
        "costDollars": { "total": 0.007 },
    })
}

async fn add_provider(app: &Application, owner: &User, input: Value) -> Value {
    app.post(PROVIDERS)
        .acting_as(owner)
        .json(input)
        .await
        .assert_created()
        .json()
}

async fn providers(app: &Application, owner: &User) -> Value {
    app.get(PROVIDERS).acting_as(owner).await.assert_ok().json()
}

async fn search(app: &Application, token: &str) -> Value {
    tool(app, token, "web_search", json!({ "query": "rust ownership" })).await
}

async fn assert_limit_is_closed(app: &Application, member: &User, owner_token: &str, outsider: &User) {
    let no_limit = json!({ "limit_micro_usd": null });
    app.get(LIMIT).acting_as(member).await.assert_forbidden();
    app.put(LIMIT)
        .acting_as(member)
        .json(no_limit.clone())
        .await
        .assert_forbidden();
    app.get(LIMIT).token(owner_token).await.assert_forbidden();
    app.put(LIMIT)
        .token(owner_token)
        .json(no_limit.clone())
        .await
        .assert_forbidden();
    app.get(LIMIT).acting_as(outsider).await.assert_not_found();
    app.put(LIMIT)
        .acting_as(outsider)
        .json(no_limit)
        .await
        .assert_not_found();
}

async fn agent_key(app: &Application) -> (User, String) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let agent = an_agent(&workspace, "Builder").await;
    let (_, token) = create_api_key(workspace.id, agent.id, "runner", "write", None, None)
        .await
        .expect("a key");
    let _providers = client::fake().with(EXA, exa_reply());
    add_provider(app, &owner, json!({ "kind": "exa", "api_key": "exa-secret" })).await;

    (owner, token)
}

// An agent searches with the workspace's default provider and the cost is kept.
// GIVEN Exa as the default and Brave at 3000 micro-dollars, and an agent with a write key
// WHEN the agent searches, and searches again after Brave becomes the default
// THEN each reply has the title, link and text of the web results, as one line each
// AND a result with null fields is kept, and one without a readable link or title is not
// AND the rows hold the agent, the provider and the cost: Exa's 7000 and Brave's saved 3000
// AND removing Brave, the default, makes Exa the default again
// AND a reply that Exa charged 9000 for is recorded at that cost, though its results cannot be read
#[laravel::test]
async fn an_agent_searches_through_exa_and_brave_and_each_search_is_recorded(app: Application) {
    let (owner, token) = agent_key(&app).await;
    let exa_replies = client::sequence()
        .push(exa_reply())
        .push(json!({ "results": "odd", "costDollars": { "total": 0.009 } }));
    let providers_fake = client::fake().prevent_stray_requests().with(EXA, exa_replies).with(
        BRAVE,
        json!({ "web": { "results": [
            {
                "title": "Tokio",
                "url": "https://tokio.rs/",
                "description": "An async runtime.",
                "extra_snippets": ["Reliable."],
            },
            {
                "title": null,
                "url": "https://example.com/bare",
                "description": null,
                "extra_snippets": null,
                "page_age": null,
            },
            { "title": "No link" },
        ] } }),
    );
    let brave = add_provider(
        &app,
        &owner,
        json!({ "kind": "brave", "api_key": "brave-secret", "price_micro_usd": 3000 }),
    )
    .await;

    let bare = json!({ "title": "", "url": "https://example.com/bare", "text": "", "published_at": null });
    let through_exa = search(&app, &token).await;
    let brave_url = format!("{PROVIDERS}/{}", brave["search_provider_id"].as_str().expect("an id"));
    app.patch(&brave_url)
        .acting_as(&owner)
        .json(json!({ "is_default": true }))
        .await
        .assert_no_content();
    let through_brave = search(&app, &token).await;

    assert_eq!(
        through_exa["structuredContent"],
        json!({ "provider": "exa", "results": [{
            "title": "Rust book",
            "url": "https://doc.rust-lang.org/book",
            "text": "Ownership Borrowing",
            "published_at": "2026-01-01T00:00:00.000Z",
        }, bare] })
    );
    assert_eq!(
        through_brave["structuredContent"],
        json!({ "provider": "brave", "results": [{
            "title": "Tokio",
            "url": "https://tokio.rs/",
            "text": "An async runtime. Reliable.",
            "published_at": null,
        }, bare] })
    );
    providers_fake.assert_sent(|request| request.has_header("x-api-key", "exa-secret"));
    providers_fake.assert_sent(|request| request.has_header("x-subscription-token", "brave-secret"));
    let rows: Vec<_> = WebSearch::query()
        .order_by(WebSearch::id.asc())
        .get()
        .await
        .expect("searches")
        .into_iter()
        .map(|row| (row.provider_kind, row.cost_micro_usd, row.session_id))
        .collect();
    assert_eq!(
        rows,
        [
            (SearchProviderKind::Exa, Some(7000), None),
            (SearchProviderKind::Brave, Some(3000), None),
        ]
    );

    app.delete(&brave_url).acting_as(&owner).await.assert_no_content();

    let left = providers(&app, &owner).await;
    assert_eq!(left.as_array().map(Vec::len), Some(1));
    assert_eq!(left[0]["kind"], "exa");
    assert_eq!(left[0]["is_default"], true);

    let unreadable = search(&app, &token).await;

    assert_eq!(
        failure_text(&unreadable),
        "Exa answered this search, but Denrei could not read the answer."
    );
    app.assert_database_has("web_searches", json!({ "cost_micro_usd": 9000 }))
        .await;
}

// A key that the provider refuses is not saved.
// GIVEN a workspace without a provider
// WHEN its owner adds Brave with a refused key, then adds Exa and replaces its key with a refused one
// THEN each refusal is a validation error on api_key that names the provider
// AND only Exa is saved, with its first key
#[laravel::test]
async fn a_refused_key_saves_nothing(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let _providers = client::fake()
        .with(EXA, client::sequence().push(exa_reply()).push(401))
        .with(
            BRAVE,
            client::response()
                .status(422)
                .body(r#"{"error":{"code":"SUBSCRIPTION_TOKEN_INVALID"}}"#),
        );

    let refused_add = app
        .post(PROVIDERS)
        .acting_as(&owner)
        .json(json!({ "kind": "brave", "api_key": "wrong" }))
        .await;
    let exa = add_provider(&app, &owner, json!({ "kind": "exa", "api_key": "exa-secret" })).await;
    let exa_id = exa["search_provider_id"].as_str().expect("an id");
    let refused_replacement = app
        .put(format!("{PROVIDERS}/{exa_id}/key"))
        .acting_as(&owner)
        .json(json!({ "api_key": "wrong" }))
        .await;

    for (reply, message) in [
        (refused_add, "Brave Search rejected this key."),
        (refused_replacement, "Exa rejected this key."),
    ] {
        let reply = reply.assert_unprocessable().assert_invalid(&["api_key"]).json();
        assert_eq!(reply["errors"]["api_key"][0], message);
    }
    app.assert_database_count("search_providers", 1).await;
    app.assert_database_count("web_searches", 0).await;
    let api_key = SearchProvider::query()
        .first()
        .await
        .expect("a query")
        .expect("Exa")
        .encrypted_api_key;
    assert_eq!(api_key.as_str(), "exa-secret");
}

// A key that stops working shows on the provider until a search works again.
// GIVEN Exa as the provider
// WHEN Exa answers 401 to a search, and answers the next one
// THEN the agent gets one sentence and the provider is key_rejected, with no row for that search
// AND the next search makes it connected again
// AND a late 401 to a search that used a key since replaced leaves the new key connected
#[laravel::test]
async fn a_key_refused_during_a_search_marks_the_provider(app: Application) {
    let (owner, token) = agent_key(&app).await;
    let _providers = client::fake().with(
        EXA,
        client::sequence()
            .push(401)
            .push(exa_reply())
            .push(exa_reply())
            .push(401),
    );

    let refused = search(&app, &token).await;

    assert_eq!(
        failure_text(&refused),
        "Exa rejected this workspace's key, so an owner must replace it in Settings."
    );
    assert_eq!(providers(&app, &owner).await[0]["status"], "key_rejected");
    app.assert_database_count("web_searches", 0).await;

    search(&app, &token).await;

    assert_eq!(providers(&app, &owner).await[0]["status"], "connected");

    // A search that loaded the provider before its key was replaced, and is answered after.
    let stale = SearchProvider::query().first().await.expect("a query").expect("Exa");
    app.put(format!("{PROVIDERS}/{}/key", stale.id))
        .acting_as(&owner)
        .json(json!({ "api_key": "new-secret" }))
        .await
        .assert_no_content();

    let late = search_web(&stale, owner.id, None, "rust", 5).await.expect("a search");

    assert!(matches!(late, Err(SearchFailure::KeyRejected)));
    assert_eq!(providers(&app, &owner).await[0]["status"], "connected");
}

// A reached limit stops searches until it is raised or cleared, and counts this month only.
// GIVEN Exa at 7000 micro-dollars a search, a limit of 7000 and an older search of last month
// WHEN the agent searches twice, then after the limit is 14000, and after it is cleared
// THEN only the second search is refused, without a call to Exa
// AND the refusal names the limit but no amount
#[laravel::test]
async fn a_reached_monthly_limit_refuses_searches(app: Application) {
    let (owner, token) = agent_key(&app).await;
    let providers_fake = client::fake().prevent_stray_requests().with(EXA, exa_reply());
    let set_limit = async |limit: Option<i64>| {
        app.put(LIMIT)
            .acting_as(&owner)
            .json(json!({ "limit_micro_usd": limit }))
            .await
            .assert_ok();
    };
    set_limit(Some(7000)).await;
    search(&app, &token).await;
    db::query!("UPDATE web_searches SET created_at = date_trunc('month', created_at, 'UTC') - interval '1 second'")
        .statement()
        .await
        .expect("a search of last month");

    let allowed = search(&app, &token).await;
    let refused = search(&app, &token).await;

    assert_eq!(allowed["structuredContent"]["provider"], "exa");
    assert_eq!(
        failure_text(&refused),
        "This workspace reached its monthly web search limit. An owner can raise it in Settings."
    );
    providers_fake.assert_sent_count(2);

    set_limit(Some(14_000)).await;
    let raised = search(&app, &token).await;
    set_limit(None).await;
    let cleared = search(&app, &token).await;

    assert_eq!(raised["structuredContent"]["provider"], "exa");
    assert_eq!(cleared["structuredContent"]["provider"], "exa");
    providers_fake.assert_sent_count(4);
    app.assert_database_count("web_searches", 4).await;
}

// Only owners and admins in their own session manage providers and the limit, and no reply holds a key.
// GIVEN Exa in "acme", a member, an agent with the admin role and its write key, the owner's write key, and an outsider
// WHEN each of them reads or changes the providers or the monthly limit
// THEN the member and both keys get 403 and the outsider gets 404
// AND the owner's list holds no key
#[laravel::test]
async fn only_people_who_manage_the_workspace_manage_search_providers(app: Application) {
    let (owner, agent_token) = agent_key(&app).await;
    let member = a_user("member@example.com").await;
    let outsider = a_user("outsider@example.com").await;
    a_workspace(&outsider, "beta").await;
    let listed = providers(&app, &owner).await;
    let provider_id = listed[0]["search_provider_id"].as_str().expect("an id");
    let workspace = Workspace::first_where(Workspace::slug.eq("acme"))
        .await
        .expect("a query")
        .expect("acme");
    join(&workspace, &member, "member").await;
    db::query!("UPDATE workspace_members SET role = 'admin' WHERE role = 'member' AND user_id <> {member.id}")
        .statement()
        .await
        .expect("an agent with the admin role");

    app.get(PROVIDERS).acting_as(&member).await.assert_forbidden();
    app.delete(format!("{PROVIDERS}/{provider_id}"))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.get(PROVIDERS).token(&agent_token).await.assert_forbidden();
    app.delete(format!("{PROVIDERS}/{provider_id}"))
        .token(&agent_token)
        .await
        .assert_forbidden();
    // An agent can hold its owner's key, and a provider spends money.
    let owner_token = an_api_key(&app, &owner, "write").await;
    let one = format!("{PROVIDERS}/{provider_id}");
    app.get(PROVIDERS).token(&owner_token).await.assert_forbidden();
    app.post(PROVIDERS)
        .token(&owner_token)
        .json(json!({ "kind": "brave", "api_key": "brave-secret" }))
        .await
        .assert_forbidden();
    app.patch(&one)
        .token(&owner_token)
        .json(json!({ "is_default": true }))
        .await
        .assert_forbidden();
    app.put(format!("{one}/key"))
        .token(&owner_token)
        .json(json!({ "api_key": "other-secret" }))
        .await
        .assert_forbidden();
    app.delete(&one).token(&owner_token).await.assert_forbidden();
    app.get(PROVIDERS).acting_as(&outsider).await.assert_not_found();
    app.delete(format!("/api/workspaces/beta/search-providers/{provider_id}"))
        .acting_as(&outsider)
        .await
        .assert_not_found();

    assert_eq!(
        listed,
        json!([{
            "search_provider_id": provider_id,
            "kind": "exa",
            "price_micro_usd": null,
            "status": "connected",
            "is_default": true,
        }])
    );
    assert_limit_is_closed(&app, &member, &owner_token, &outsider).await;
    app.assert_database_count("search_providers", 1).await;
}

// The tool exists only where a search can run and for a key that may spend money.
// GIVEN a workspace with a read key and a write key
// WHEN each lists the tools before and after the owner adds Exa
// THEN web_search is listed only for the write key once Exa exists
// AND a call before that names the missing provider, and the read key's call is refused
#[laravel::test]
async fn the_search_tool_needs_a_provider_and_a_write_key(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let read = an_api_key(&app, &owner, "read").await;
    let write = an_api_key(&app, &owner, "write").await;

    let without_provider = rpc(&app, &write, LEGACY_VERSION, "tools/list", json!({})).await;
    let refused = search(&app, &write).await;
    let _providers = client::fake().with(EXA, exa_reply());
    add_provider(&app, &owner, json!({ "kind": "exa", "api_key": "exa-secret" })).await;
    let for_read = rpc(&app, &read, LEGACY_VERSION, "tools/list", json!({})).await;
    let for_write = rpc(&app, &write, LEGACY_VERSION, "tools/list", json!({})).await;

    assert!(!tool_names(&without_provider).contains(&"web_search"));
    assert_eq!(
        failure_text(&refused),
        "This workspace has no web search provider. An owner can add one in Settings."
    );
    assert!(!tool_names(&for_read).contains(&"web_search"));
    assert!(tool_names(&for_write).contains(&"web_search"));
    assert_eq!(failure_text(&search(&app, &read).await), "This key is read-only.");
}

// An Assistant gets the tool too, and its search counts for the session that asked.
// GIVEN Exa and an Assistant with an OpenAI-compatible provider
// WHEN a member asks it something and its model calls web_search
// THEN the model is offered the tool
// AND the row holds the Assistant, that session and the cost of 7000
// AND the prompt is marked, so that Run again never pays for the search twice
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_search_is_recorded_with_its_session(app: Application) {
    let _queue = queue::fake();
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let _providers = client::fake().with(EXA, exa_reply());
    add_provider(&app, &owner, json!({ "kind": "exa", "api_key": "exa-secret" })).await;

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |Json(request): Json<Value>| async move {
        let messages = request["messages"].as_array().expect("messages");
        let event = if messages.last().expect("a message")["role"] == "tool" {
            json!({ "choices": [{ "delta": { "content": "Done." }, "finish_reason": "stop" }] })
        } else {
            let tools = request["tools"].as_array().expect("tools");
            assert!(tools.iter().any(|tool| tool["function"]["name"] == "web_search"));
            let function = json!({ "name": "web_search", "arguments": r#"{"query":"rust"}"# });
            let call = json!({ "index": 0, "id": "call_1", "type": "function", "function": function });
            json!({ "choices": [{ "delta": { "tool_calls": [call] } }] })
        };
        format!("data: {event}\n\ndata: [DONE]\n\n")
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let model = app
        .post("/api/workspaces/acme/ai-providers")
        .acting_as(&owner)
        .json(json!({ "name": "Local", "kind": "openai_compatible", "base_url": base, "api_key": "model-secret" }))
        .await
        .assert_created()
        .json();
    let assistant = app
        .post("/api/workspaces/acme/agents")
        .acting_as(&owner)
        .json(json!({ "name": "Analyst", "provider_id": model["provider_id"], "model": "analyst" }))
        .await
        .assert_created()
        .json();
    let session = app
        .post("/api/workspaces/acme/sessions")
        .acting_as(&owner)
        .json(json!({ "text": "Search", "file_ids": [], "agent_id": assistant["user_id"] }))
        .await
        .assert_created()
        .json();
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");

    RunAssistant {
        workspace_id: workspace.id,
        session_id,
    }
    .handle()
    .await
    .expect("a turn");

    let row = WebSearch::query().first().await.expect("a query").expect("a search");
    assert_eq!(row.agent_id.to_string(), assistant["user_id"].as_str().expect("an id"));
    assert_eq!(row.session_id, Some(session_id));
    assert_eq!(row.cost_micro_usd, Some(7000));
    let prompt = SessionEntry::first_where(SessionEntry::kind.eq(SessionEntryKind::Prompt))
        .await
        .expect("a query")
        .expect("the prompt");
    assert_eq!(prompt.body["tool_write_started"], true);
}
