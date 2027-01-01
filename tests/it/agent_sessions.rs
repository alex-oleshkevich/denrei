use crate::common::roster;

use crate::common::http;

use crate::common::agents;

use app::actions::agent_sessions::close_idle_sessions;
use app::actions::files::{MAX_ATTACHMENTS_PER_MESSAGE, SESSION_IMAGE_LIMIT_BYTES, TEXT_LIMIT_BYTES, sweep_files};
use app::actions::plans::replies::{Author, Origin};
use app::actions::runners::delete_runner;
use app::actions::session_questions::ask_question;
use app::jobs::assistant::{RunAssistant, recover_interrupted_turns};
use app::jobs::email_agent_stopped::EmailAgentStopped;
use app::models::{
    AgentMemory, AgentSession, File, Issue, Reference, ReferenceKind, SessionEntry, SessionEntryKind, SessionStatus,
    SteerState, User, UserKind, Workspace,
};
use app::runner::{AgentChoice, AgentOptions, RunnerKey, RunnerRegistry};
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use http::{
    a_project, an_issue, an_uploaded_file, app_allowing_private_urls, confirm, issue_url, put_bytes, request_upload,
};
use laravel::db;
use laravel::model::{create, update};
use laravel::queue;
use laravel::str::{Uuid, uuid};
use laravel::testing::TestResponse;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, join, last_sync_id};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;

fn sessions_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/sessions")
}

async fn an_agent_with_runner(workspace: &Workspace, name: &str) -> User {
    agents::an_agent_with_runner(workspace, name, "disconnected").await
}

async fn go_online(workspace: &Workspace, agent: &User) -> RunnerKey {
    let key = RunnerKey {
        workspace_id: workspace.id,
        user_id: agent.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    registry.register(key.clone(), sender);

    key
}

async fn start(app: &Application, user: &User, agent: &User, text: &str) -> Value {
    app.post(sessions_url("acme"))
        .json(json!({ "text": text, "file_ids": [], "agent_id": agent.id }))
        .acting_as(user)
        .await
        .assert_created()
        .json()
}

async fn age(session_id: &str, days: i64) {
    db::query!(
        "UPDATE agent_sessions SET last_activity_at = now() - make_interval(days => {days}::int) WHERE id = {session_id}::uuid"
    )
    .statement()
    .await
    .expect("an update");
}

async fn mark_sent(session: &Value) {
    let session_id = session["session_id"].as_str().expect("an id");
    db::query!("UPDATE session_entries SET sent_at = now() WHERE session_id = {session_id}::uuid")
        .statement()
        .await
        .expect("an update");
}

fn session_target(session: &Value) -> String {
    format!(
        "{}/{}",
        sessions_url("acme"),
        session["session_id"].as_str().expect("an id")
    )
}

async fn session_row(session: &Value) -> AgentSession {
    AgentSession::find_or_fail(
        session["session_id"]
            .as_str()
            .expect("an id")
            .parse::<laravel::str::Uuid>()
            .expect("a uuid"),
    )
    .await
    .expect("a session")
}

pub async fn an_assistant(app: &Application, owner: &User, base: &str) -> Value {
    let provider = app
        .post("/api/workspaces/acme/ai-providers")
        .acting_as(owner)
        .json(json!({"name":"Local","kind":"openai_compatible","base_url":base,"api_key":uuid().to_string()}))
        .await
        .assert_created()
        .json();
    app.post("/api/workspaces/acme/agents")
        .acting_as(owner)
        .json(json!({"name":"Analyst","provider_id":provider["provider_id"],"model":"analyst","effort":"low"}))
        .await
        .assert_created()
        .json()
}

#[laravel::test]
async fn an_interrupted_assistant_turn_fails_without_replaying_the_prompt(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    a_workspace(&ada, "acme").await;
    let agent = an_assistant(&app, &ada, "https://example.com/v1").await;
    let session = app
        .post(sessions_url("acme"))
        .acting_as(&ada)
        .json(json!({"text":"Create an issue","file_ids":[],"agent_id":agent["user_id"]}))
        .await
        .assert_created()
        .json();
    let session_id = session_row(&session).await.id;
    db::query!("UPDATE agent_sessions SET status = 'running' WHERE id = {session_id}")
        .statement()
        .await
        .expect("a running session");
    db::query!("UPDATE session_entries SET sent_at = now() - interval '11 minutes' WHERE session_id = {session_id}")
        .statement()
        .await
        .expect("an interrupted turn");

    recover_interrupted_turns().await.expect("recovery");
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["status"], "error");
    assert_eq!(detail["entries"][0]["is_queued"], false);
    assert_eq!(detail["entries"][1]["provider_error"], "interrupted");
}

#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_cannot_run_again_after_attempting_a_write(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_project(&app, "acme", &ada, "PAY").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |State(started): State<Arc<AtomicBool>>, Json(request): Json<Value>| async move {
        let messages = request["messages"].as_array().expect("messages");
        if !started.swap(true, Ordering::Relaxed) || messages.last().expect("a message")["role"] == "tool" {
            return (StatusCode::BAD_GATEWAY, String::new());
        }
        let args = json!({"project":"PAY","text":"Use euros.","kind":"decision"});
        let call = json!({"index":0,"id":"call_1","type":"function","function":{"name":"memory_record","arguments":args.to_string()}});
        let event = json!({"choices":[{"delta":{"tool_calls":[call]}}]});
        (StatusCode::OK, format!("data: {event}\n\ndata: [DONE]\n\n"))
    };
    let server = Router::new()
        .route("/v1/chat/completions", post(handler))
        .with_state(Arc::new(AtomicBool::new(false)));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let agent = an_assistant(&app, &ada, &base).await;
    let session = app
        .post(sessions_url("acme"))
        .acting_as(&ada)
        .json(json!({"text":"Remember the currency","file_ids":[],"agent_id":agent["user_id"]}))
        .await
        .assert_created()
        .json();
    let session_id = session_row(&session).await.id;
    let run = || RunAssistant {
        workspace_id: acme.id,
        session_id,
    };
    let retry = format!("{}/run-again", session_target(&session));
    run().handle().await.expect("fail before writing");
    app.post(&retry).acting_as(&ada).await.assert_no_content();
    let entries = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    let queued = entries["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .find(|entry| entry["is_queued"] == true)
        .expect("a queued prompt");
    assert_eq!(queued["entry_id"], session["prompt_entry_id"]);
    run().handle().await.expect("fail after writing");

    assert_eq!(session_row(&session).await.status, SessionStatus::Error);
    assert_eq!(AgentMemory::query().count().await.expect("memories"), 1);
    app.post(&retry).acting_as(&ada).await.assert_status(409);
}

// GIVEN an Assistant with an OpenAI-compatible provider and no runner
// WHEN the provider calls issue_list and streams a reply based on the result
// THEN the ordinary session shows the complete reply with the agent's model and effort
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_uses_workspace_tools_and_replies_without_a_runner(app: Application) {
    let queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    an_issue(&app, "acme", &project, &ada, "Fix the login").await;

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |Json(request): Json<Value>| async move {
        assert_eq!(request["model"], "analyst");
        assert_eq!(request["reasoning_effort"], "low");
        let last = request["messages"]
            .as_array()
            .and_then(|messages| messages.last())
            .expect("a message");
        if last["role"] == "tool" {
            assert_eq!(last["tool_call_id"], "call_1");
            assert!(
                last["content"]
                    .as_str()
                    .expect("a tool result")
                    .contains("Fix the login")
            );
            return "data: {\"choices\":[{\"delta\":{\"content\":\"Fix the \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"login\"}}]}\n\ndata: [DONE]\n\n".to_owned();
        }
        let call = json!({"index":0,"id":"call_1","type":"function","function":{"name":"issue_list","arguments":"{}"}});
        let event = json!({"choices":[{"delta":{"tool_calls":[call]}}]});
        format!("data: {event}\n\ndata: [DONE]\n\n")
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let agent = an_assistant(&app, &ada, &base).await;
    let task = app
        .post("/api/workspaces/acme/loops")
        .acting_as(&ada)
        .json(json!({"title":"Triage","instructions":"List issues","agent_id":agent["user_id"]}))
        .await
        .assert_created()
        .json();
    let loop_id = task["loop_id"].as_str().expect("a loop");
    let session = app
        .post(format!("/api/workspaces/acme/loops/{loop_id}/runs"))
        .acting_as(&ada)
        .await
        .assert_created()
        .json();
    let session_id = session_row(&session).await.id;
    queue.assert_pushed_where::<RunAssistant>(|job| job.session_id == session_id);
    RunAssistant {
        workspace_id: acme.id,
        session_id,
    }
    .handle()
    .await
    .expect("the assistant turn");

    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["status"], "idle");
    assert_eq!(detail["loop_id"], loop_id);
    assert_eq!(detail["is_assistant"], true);
    assert!(detail["plan_id"].is_null());
    assert_eq!(detail["entries"][1]["kind"], "reply");
    assert_eq!(detail["entries"][1]["text"], "Fix the login");
}

// GIVEN a person starts a project-scoped Assistant chat
// WHEN the Assistant requests a local issue, an issue outside the project, and a missing issue
// THEN each event references the sending prompt and unavailable targets have the same redacted payload
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_requests_only_scoped_tracker_views(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let workspace = a_workspace(&ada, "acme").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let other = a_project(&app, "acme", &ada, "API").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Open this issue").await;
    let foreign = an_issue(&app, "acme", &other, &ada, "Issue outside chat scope").await;
    let calls: Vec<Value> = [
        json!({"view":"issues","project_id":project["project_id"],"focus_issue_id":issue["issue_id"]}),
        json!({"view":"issue","project_id":other["project_id"],"issue_id":foreign["issue_id"]}),
        json!({"view":"issue","project_id":project["project_id"],"issue_id":uuid()}),
        json!({"view":"issue","project_id":project["project_id"],"issue_id":issue["issue_id"],"route":"/issues"}),
    ]
    .into_iter()
    .enumerate()
    .map(|(index, arguments)| {
        json!({"index":index,"id":format!("call_{index}"),"type":"function",
               "function":{"name":"open_tracker_view","arguments":arguments.to_string()}})
    })
    .collect();
    let event = json!({"choices":[{"delta":{"tool_calls":calls}}]});
    let handler = move |Json(request): Json<Value>| {
        let event = event.clone();
        async move {
            let messages = request["messages"].as_array().expect("messages");
            let delta = if messages.last().expect("message")["role"] == "tool" {
                json!({"choices":[{"delta":{"content":"Ready."}}]})
            } else {
                event
            };
            format!("data: {delta}\n\ndata: [DONE]\n\n")
        }
    };
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let agent = an_assistant(&app, &ada, &base).await;
    let session = app
        .post(sessions_url("acme"))
        .acting_as(&ada)
        .json(json!({"text":"Show this issue in the list","file_ids":[],"agent_id":agent["user_id"],"project_id":project["project_id"]}))
        .await
        .assert_created()
        .json();
    RunAssistant {
        workspace_id: workspace.id,
        session_id: session_row(&session).await.id,
    }
    .handle()
    .await
    .expect("Assistant turn");
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    let events: Vec<&Value> = detail["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .filter(|entry| entry["kind"] == "tool")
        .collect();
    assert_eq!(events.len(), 3);
    assert!(
        events
            .iter()
            .all(|entry| entry["prompt_entry_id"] == session["prompt_entry_id"])
    );
    assert_eq!(
        events[0]["tracker_view"],
        json!({"kind":"issues","project_id":project["project_id"],"focus_issue_id":issue["issue_id"]})
    );
    assert_eq!(events[1]["tracker_view"], json!({"kind":"unavailable"}));
    assert_eq!(events[2]["tracker_view"], events[1]["tracker_view"]);
}

#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_attaches_and_draws_on_one_plan_in_the_same_turn(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |Json(request): Json<Value>| async move {
        let messages = request["messages"].as_array().expect("messages");
        let tools = request["tools"].as_array().expect("tools");
        let has_tool = |name| tools.iter().any(|tool| tool["function"]["name"] == name);
        let call = |index, id, name, args: Value| json!({"index":index,"id":id,"type":"function","function":{"name":name,"arguments":args.to_string()}});
        let last = messages.last().expect("last message");
        let delta = if last["role"] == "user" {
            assert!(has_tool("plan_start"));
            assert!(!has_tool("plan_draw"));
            json!({"tool_calls":[call(0, "start", "plan_start", json!({})), call(1, "again", "plan_start", json!({}))]})
        } else if last["tool_call_id"] == "again" {
            assert!(has_tool("plan_draw"));
            assert!(has_tool("question_ask"));
            assert!(!has_tool("plan_start"));
            assert_eq!(messages[messages.len() - 2]["content"], last["content"]);
            let result: Value = serde_json::from_str(last["content"].as_str().expect("tool result")).expect("plan id");
            let plan_id = result["plan_id"].as_str().expect("an id");
            assert!(messages[0]["content"].as_str().expect("instructions").contains(plan_id));
            let args = json!({"plan":plan_id,"items":[{"id":"login","kind":"sticky","text":"Sign in"}]});
            json!({"tool_calls":[call(0, "draw", "plan_draw", args)]})
        } else {
            json!({"content":"I drew the sign-in flow."})
        };
        let event = json!({"choices":[{"delta":delta}]});
        format!("data: {event}\n\ndata: [DONE]\n\n")
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let agent = an_assistant(&app, &ada, &base).await;
    let session = app
        .post(sessions_url("acme"))
        .acting_as(&ada)
        .json(json!({
            "text":"Sketch sign-in","file_ids":[],"project_id":project["project_id"],
            "agent_id":agent["user_id"],"plan_id":null,
        }))
        .await
        .assert_created()
        .json();
    let session_id = session_row(&session).await.id;
    let url = session_target(&session);
    let send = |text| {
        app.post(format!("{url}/messages"))
            .acting_as(&ada)
            .json(json!({"text":text,"file_ids":[]}))
    };
    let before_attach = send("Add an error state").await.assert_status(202).json();
    RunAssistant {
        workspace_id: acme.id,
        session_id,
    }
    .handle()
    .await
    .expect("the planning turn");

    let detail = app.get(&url).acting_as(&ada).await.assert_ok().json();
    assert_eq!(detail["session_id"], session["session_id"]);
    let prompt = &detail["entries"][0];
    assert_eq!(prompt["entry_id"], session["prompt_entry_id"]);
    assert_eq!(prompt["attached_plan_id"], detail["plan_id"]);
    let plan_id = detail["plan_id"].as_str().expect("an attached plan");
    let replies = app
        .get(format!("/api/workspaces/acme/plans/{plan_id}/replies"))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(replies[0]["prompt_entry_id"], prompt["entry_id"]);
    assert_eq!(replies[0]["board_item_ids"].as_array().expect("board items").len(), 1);
    let after_attach = send("Add a loading state").await.assert_status(202).json();
    let other = a_project(&app, "acme", &ada, "WEB").await;
    app.patch(format!("/api/workspaces/acme/plans/{plan_id}"))
        .acting_as(&ada)
        .json(json!({"project_id":other["project_id"]}))
        .await
        .assert_ok();
    for entry in [before_attach, after_attach] {
        let entry_id: Uuid = serde_json::from_value(entry["entry_id"].clone()).expect("prompt id");
        let queued = SessionEntry::find_or_fail(entry_id).await.expect("queued prompt");
        assert_eq!(queued.body["plan_project_id"], project["project_id"]);
    }
}

// GIVEN an Assistant that Ada mentioned on PAY-1
// WHEN its turn calls question_ask and ends
// THEN the session is asking, and the email about a stopped agent is queued
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_asks_and_the_starter_gets_an_email(app: Application) {
    let queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let handler = |Json(request): Json<Value>| async move {
        let messages = request["messages"].as_array().expect("messages");
        if messages.last().expect("a message")["role"] == "tool" {
            return "data: {\"choices\":[{\"delta\":{\"content\":\"I wait.\"}}]}\n\ndata: [DONE]\n\n".to_owned();
        }
        let arguments = json!({ "question": "Which currency?" }).to_string();
        let call =
            json!({"index":0,"id":"call_1","type":"function","function":{"name":"question_ask","arguments":arguments}});
        let event = json!({"choices":[{"delta":{"tool_calls":[call]}}]});
        format!("data: {event}\n\ndata: [DONE]\n\n")
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let agent = an_assistant(&app, &ada, &base).await;
    let body = format!(
        "[[user:{}]] Review the issue",
        agent["user_id"].as_str().expect("an id")
    );
    http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": body })).await;
    let session_id = AgentSession::query().get().await.expect("sessions")[0].id;

    RunAssistant {
        workspace_id: acme.id,
        session_id,
    }
    .handle()
    .await
    .expect("the assistant turn");

    let session = AgentSession::find_or_fail(session_id).await.expect("a session");
    assert_eq!(session.status, SessionStatus::Asking);
    queue.assert_pushed_where::<EmailAgentStopped>(|job| job.session_id == session_id);
}

async fn assert_answer_context(
    app: &Application,
    owner: &User,
    url: &str,
    question_id: Uuid,
    page_id: &Value,
    is_legacy: bool,
) {
    let independent = app
        .post(url)
        .acting_as(owner)
        .json(json!({"text":"Separate request","file_ids":[],"plan_id":null}))
        .await
        .assert_status(202)
        .json();
    let independent_id = serde_json::from_value::<Uuid>(independent["entry_id"].clone()).expect("an entry id");
    let stored = SessionEntry::find_or_fail(independent_id)
        .await
        .expect("an independent request");
    assert!(stored.body["question"].is_null());
    assert!(stored.body["page_id"].is_null());
    let pending = SessionEntry::find_or_fail(question_id)
        .await
        .expect("a pending question");
    assert!(pending.body["answer"].is_null());

    let mut answer = json!({"text":"Friday","file_ids":[]});
    if !is_legacy {
        answer["question_id"] = json!(question_id);
        answer["plan_id"] = json!(uuid());
    }
    let entry = app
        .post(url)
        .acting_as(owner)
        .json(answer)
        .await
        .assert_status(202)
        .json();
    let entry_id = serde_json::from_value::<Uuid>(entry["entry_id"].clone()).expect("an entry id");
    let stored = SessionEntry::find_or_fail(entry_id).await.expect("an answer");
    assert_eq!(stored.body["page_id"], *page_id);
    assert_eq!(stored.body["selected_text"], "Release date");
    assert_eq!(stored.body["context_plan_id"], Value::Null);
}

#[laravel::test]
async fn assistant_answers_inherit_the_question_context(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let agent = an_assistant(&app, &ada, "https://example.com/v1").await;
    let page = app
        .post("/api/workspaces/acme/pages")
        .acting_as(&ada)
        .json(json!({"title":"Release checklist"}))
        .await
        .assert_created()
        .json();
    let workspace_id = acme.id;
    let agent_id: Uuid = serde_json::from_value(agent["user_id"].clone()).expect("an agent id");
    for is_legacy in [false, true] {
        let session = app
            .post(sessions_url("acme"))
            .acting_as(&ada)
            .json(json!({
                "text":"Review this", "file_ids":[], "agent_id":agent_id,
                "page_id":page["page_id"], "plan_id":null, "selected_text":"Release date",
            }))
            .await
            .assert_created()
            .json();
        mark_sent(&session).await;
        let session_id = session_row(&session).await.id;
        let prompt_entry_id = serde_json::from_value(session["prompt_entry_id"].clone()).expect("a prompt id");
        let origin = Origin::Prompt {
            plan_id: None,
            session_plan_id: None,
            prompt_entry_id,
            plan_project_id: None,
        };
        ask_question(
            &Author {
                workspace_id,
                agent_id,
                origin,
            },
            None,
            "Which date?",
            vec![],
            None,
        )
        .await
        .expect("an open question");
        let mut question = SessionEntry::first_where(
            SessionEntry::session_id.eq(session_id) & SessionEntry::kind.eq(SessionEntryKind::Question),
        )
        .await
        .expect("a lookup")
        .expect("a question");
        assert_eq!(question.body["prompt_entry_id"], json!(prompt_entry_id));
        if is_legacy {
            let mut body = question.body.take();
            body.as_object_mut().expect("a question body").remove("prompt_entry_id");
            update!(question { body }).await.expect("a legacy question");
        }

        let url = format!("{}/messages", session_target(&session));
        assert_answer_context(&app, &ada, &url, question.id, &page["page_id"], is_legacy).await;
    }
}

// The model learns which page a message is about, and only from the workspace of that page.
// GIVEN an Assistant in "acme", a page of "acme" and a page of "globex"
// WHEN a member of "acme" asks about the page of "globex"
// THEN the reply is 422 on page_id
// WHEN they ask about the page of "acme" with the selected text "Ship it"
// THEN the model gets the page id and "Ship it" before the message, also on a follow-up
// AND the chat shows the message alone
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_learns_the_page_and_selection_of_its_workspace_only(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&ada, "globex").await;
    let mut page_ids = Vec::new();
    for slug in ["acme", "globex"] {
        let page = app
            .post(format!("/api/workspaces/{slug}/pages"))
            .acting_as(&ada)
            .json(json!({"title":"Release checklist"}))
            .await
            .assert_created()
            .json();
        page_ids.push(page["page_id"].as_str().expect("a page id").to_owned());
    }

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let page_id = page_ids[0].clone();
    let handler = move |Json(request): Json<Value>| async move {
        let asked = request["messages"]
            .as_array()
            .and_then(|messages| messages.last())
            .and_then(|message| message["content"].as_str())
            .expect("a message");
        assert!(asked.contains(&page_id));
        assert!(asked.contains("\"Ship it\""));
        assert!(asked.ends_with("Make this shorter"));
        "data: {\"choices\":[{\"delta\":{\"content\":\"Done\"}}]}\n\ndata: [DONE]\n\n".to_owned()
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });
    let agent = an_assistant(&app, &ada, &base).await;
    let ask = |page_id: &str| {
        app.post(sessions_url("acme")).acting_as(&ada).json(json!({
            "text":"Make this shorter",
            "file_ids":[],
            "agent_id":agent["user_id"],
            "page_id":page_id,
            "selected_text":"Ship it",
        }))
    };

    ask(&page_ids[1])
        .await
        .assert_unprocessable()
        .assert_invalid(&["page_id"]);
    let session = ask(&page_ids[0]).await.assert_created().json();
    let session_id = session_row(&session).await.id;
    let turn = || RunAssistant {
        workspace_id: acme.id,
        session_id,
    };
    turn().handle().await.expect("the first turn");
    app.post(format!("{}/messages", session_target(&session)))
        .acting_as(&ada)
        .json(json!({"text":"Make this shorter","file_ids":[],"page_id":page_ids[0],"selected_text":"Ship it"}))
        .await
        .assert_status(202);
    turn().handle().await.expect("the second turn");

    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["entries"][0]["text"], "Make this shorter");
    assert_eq!(detail["entries"][0].get("selected_text"), None);
    assert_eq!(detail["entries"][3]["text"], "Done");
}

// GIVEN an agent with a runner that is offline
// WHEN a member starts a session with a multi-line prompt and then lists and opens it
// THEN the session is created with the first line as its title and a queued prompt entry,
// the list and detail show an offline runner, and the live hub records one change
#[laravel::test]
async fn a_session_starts_with_a_queued_prompt_and_an_offline_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let before = last_sync_id(&acme).await;

    let session = start(&app, &ada, &builder, "Fix the login\nthen add a test").await;

    assert_eq!(last_sync_id(&acme).await, before + 1);
    let listed = app.get(sessions_url("acme")).acting_as(&ada).await.assert_ok().json();
    assert_eq!(listed[0]["title"], "Fix the login");
    assert_eq!(listed[0]["agent"]["name"], "Builder");
    assert_eq!(listed[0]["runner"]["is_online"], false);
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["status"], "idle");
    assert_eq!(detail["steps"], json!([]));
    assert_eq!(detail["commands"], json!([]));
    assert_eq!(detail["has_earlier"], false);
    assert_eq!(detail["entries"][0]["kind"], "prompt");
    assert_eq!(detail["entries"][0]["text"], "Fix the login\nthen add a test");
    assert_eq!(detail["entries"][0]["is_queued"], true);
    assert_eq!(detail["entries"][0]["author"]["name"], "Ada");
}

// GIVEN an agent without a runner, a human as the agent and a prompt of only spaces
// WHEN a member starts a session with each
// THEN every one is 422 and no session exists
#[laravel::test]
async fn a_session_needs_an_agent_with_a_runner_and_a_prompt(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let runnerless = create!(User {
        name: "Idle",
        email: "idle@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&acme, &runnerless, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;

    for (agent, text) in [(&runnerless, "Hello"), (&builder, "   \n ")] {
        app.post(sessions_url("acme"))
            .json(json!({ "text": text, "file_ids": [], "agent_id": agent.id }))
            .acting_as(&ada)
            .await
            .assert_unprocessable();
    }

    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": ada.id }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    assert_eq!(AgentSession::query().count().await.expect("a count"), 0);
}

// GIVEN a session in "acme" and a member of "beta"
// WHEN the outsider lists, opens, prompts and sets options
// THEN every request is 404
#[laravel::test]
async fn another_workspaces_member_gets_404_for_a_session(app: Application) {
    let (ada, bob) = (a_user("ada@example.com").await, a_user("bob@example.com").await);
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&bob, "beta").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let target = format!(
        "/api/workspaces/beta/sessions/{}",
        session["session_id"].as_str().expect("an id")
    );

    app.get(sessions_url("acme")).acting_as(&bob).await.assert_not_found();
    app.get(&target).acting_as(&bob).await.assert_not_found();
    app.post(format!("{target}/messages"))
        .json(json!({ "text": "Hi", "file_ids": [] }))
        .acting_as(&bob)
        .await
        .assert_not_found();
    app.patch(&target)
        .json(json!({ "model": null, "effort": null }))
        .acting_as(&bob)
        .await
        .assert_not_found();
    let listed = app.get(sessions_url("beta")).acting_as(&bob).await.assert_ok().json();
    assert_eq!(listed, json!([]));
}

// GIVEN a started session idle for 4 days in a workspace that closes after 3, one idle for 2 days,
// and one idle for 4 days whose prompt was never sent
// WHEN the sweep runs
// THEN only the older started one is closed with closed_at set, a change is recorded, and prompts and
// option changes to it are 409
#[laravel::test]
async fn the_sweep_closes_a_session_idle_past_the_limit(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let (stale, fresh, waiting) = (
        start(&app, &ada, &builder, "Old").await,
        start(&app, &ada, &builder, "New").await,
        start(&app, &ada, &builder, "Unsent").await,
    );
    mark_sent(&stale).await;
    mark_sent(&fresh).await;
    age(stale["session_id"].as_str().expect("an id"), 4).await;
    age(fresh["session_id"].as_str().expect("an id"), 2).await;
    age(waiting["session_id"].as_str().expect("an id"), 4).await;
    let before = last_sync_id(&acme).await;

    close_idle_sessions().await.expect("a sweep");

    let closed = session_row(&stale).await;
    assert_eq!(closed.status, SessionStatus::Closed);
    assert!(closed.closed_at.is_some());
    assert_eq!(session_row(&fresh).await.status, SessionStatus::Idle);
    assert_eq!(session_row(&waiting).await.status, SessionStatus::Idle);
    assert_eq!(last_sync_id(&acme).await, before + 1);
    app.post(format!("{}/messages", session_target(&stale)))
        .json(json!({ "text": "Hi", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_status(409);
    app.patch(session_target(&stale))
        .json(json!({ "model": null, "effort": null }))
        .acting_as(&ada)
        .await
        .assert_status(409);
}

// GIVEN a session that has waited 4 days for an answer to its question, in a workspace that closes after 3
// WHEN the sweep runs
// THEN it stays open
#[laravel::test]
async fn the_sweep_keeps_a_session_with_an_open_question(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let started = start(&app, &ada, &builder, "Hello").await;
    mark_sent(&started).await;
    let mut session = session_row(&started).await;
    create!(SessionEntry {
        workspace_id: acme.id,
        session_id: session.id,
        kind: SessionEntryKind::Question,
        body: json!({ "question": "Which currency?", "options": [], "answer": null }),
    })
    .await
    .expect("a question");
    update!(session {
        status: SessionStatus::Asking
    })
    .await
    .expect("an update");
    age(&session.id.to_string(), 4).await;

    close_idle_sessions().await.expect("a sweep");

    assert_eq!(session_row(&started).await.status, SessionStatus::Asking);
}

// GIVEN two started sessions idle for 4 days in a workspace that closes after 3, each with a waiting message,
// and a Stop that still holds the message of one
// WHEN the sweep runs
// THEN the held session closes and the other stays open
#[laravel::test]
async fn the_sweep_keeps_a_session_whose_message_waits_for_the_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let held = held_session(&app, &ada, &acme, &builder, true).await;
    let waiting = held_session(&app, &ada, &acme, &builder, true).await;
    release(&app, &ada, &waiting).await.assert_status(204);
    for session in [&held, &waiting] {
        let session_id = session["session_id"].as_str().expect("an id");
        db::query!(
            "UPDATE session_entries SET sent_at = now() WHERE session_id = {session_id}::uuid AND body ->> 'text' = 'A'"
        )
        .statement()
        .await
        .expect("a started session");
        age(session_id, 4).await;
    }

    close_idle_sessions().await.expect("a sweep");

    assert_eq!(session_row(&held).await.status, SessionStatus::Closed);
    assert_eq!(session_row(&waiting).await.status, SessionStatus::Idle);
}

// B2
// GIVEN an agent with a disconnected runner, a started session, one whose prompt was never sent,
// and a second agent's started session
// WHEN the runner is deleted
// THEN the agent's started session closes in the same change as the runner
// AND the waiting session and the other agent's session stay open
#[laravel::test]
async fn deleting_a_runner_closes_its_agents_started_sessions(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let (builder, other) = (
        an_agent_with_runner(&acme, "Builder").await,
        an_agent_with_runner(&acme, "Other").await,
    );
    let (mine, waiting, theirs) = (
        start(&app, &ada, &builder, "Mine").await,
        start(&app, &ada, &builder, "Unsent").await,
        start(&app, &ada, &other, "Theirs").await,
    );
    mark_sent(&mine).await;
    mark_sent(&theirs).await;
    let runner = app::models::Runner::first_where(app::models::Runner::user_id.eq(builder.id))
        .await
        .expect("a query")
        .expect("a runner");
    let before = last_sync_id(&acme).await;

    delete_runner(acme.id, runner.id).await.expect("a delete");

    let closed = session_row(&mine).await;
    assert_eq!(closed.status, SessionStatus::Closed);
    assert!(closed.closed_at.is_some());
    assert_eq!(session_row(&theirs).await.status, SessionStatus::Idle);
    assert_eq!(session_row(&waiting).await.status, SessionStatus::Idle);
    assert_eq!(last_sync_id(&acme).await, before + 1);
    let detail = app
        .get(session_target(&waiting))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["runner"], Value::Null);
}

// GIVEN a connected runner that offers model "fast" and effort "low"
// WHEN a member sets the model to "fast", then to "slow", and then the effort to "max"
// THEN the first is 200 with an options entry and the stored model, and the others are 422
#[laravel::test]
async fn options_must_be_offered_by_the_connected_runner(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let key = RunnerKey {
        workspace_id: acme.id,
        user_id: builder.id,
    };
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    let generation = registry.register(key.clone(), sender);
    let choice = |id: &str| AgentChoice {
        id: id.to_owned(),
        name: id.to_owned(),
    };
    registry.set_options(
        &key,
        generation,
        None,
        AgentOptions {
            session_id: None,
            models: vec![choice("fast")],
            efforts: vec![choice("low")],
        },
    );

    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_ok();
    app.patch(session_target(&session))
        .json(json!({ "model": "slow", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": "max" }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert_eq!(session_row(&session).await.model.as_deref(), Some("fast"));
    let detail = app
        .get(session_target(&session))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["runner"]["is_online"], true);
    assert_eq!(detail["entries"][0]["kind"], "options");
    assert_eq!(detail["entries"][0]["before"], "default");
    assert_eq!(detail["entries"][0]["after"], "fast");
    assert_eq!(detail["entries"][0]["by"]["name"], "Ada");
    assert_eq!(SessionEntry::query().count().await.expect("a count"), 2);

    let choices = app
        .get("/api/workspaces/acme/agent-choices")
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(choices[0]["name"], "Builder");
    assert_eq!(choices[0]["runner"]["models"][0]["id"], "fast");
    assert_eq!(choices[0]["runner"]["efforts"][0]["id"], "low");
}

// GIVEN a workspace with the default of 3 days
// WHEN a member patches session_close_days to 7, 30, 5 and 0, and an outsider patches 1
// THEN 7 and 30 are saved, 5 and 0 are 422 and leave 30, and the outsider gets 404
#[laravel::test]
async fn any_member_sets_the_close_days_to_an_allowed_value(app: Application) {
    let (ada, bob, outsider) = (
        a_user("ada@example.com").await,
        a_user("bob@example.com").await,
        a_user("out@example.com").await,
    );
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &bob, "member").await;
    assert_eq!(acme.session_close_days, 3);
    let patch = |user: &User, days: i64| {
        app.patch("/api/workspaces/acme")
            .json(json!({ "session_close_days": days }))
            .acting_as(user)
    };

    let saved = patch(&bob, 7).await.assert_ok().json();
    assert_eq!(saved["session_close_days"], 7);
    patch(&ada, 30).await.assert_ok();
    patch(&ada, 5).await.assert_unprocessable();
    patch(&ada, 0).await.assert_unprocessable();
    patch(&outsider, 1).await.assert_not_found();

    let workspace = app.get("/api/workspaces/acme").acting_as(&ada).await.assert_ok().json();
    assert_eq!(workspace["session_close_days"], 30);
}

async fn a_file(workspace: &Workspace, uploader: &User, mime: &str, size: i64) -> File {
    create!(File {
        workspace_id: workspace.id,
        uploader_id: uploader.id,
        disk: laravel::config().filesystems.default.clone(),
        path: format!("files/{}/{}", workspace.id, uuid()),
        name: "notes.txt",
        mime,
        size,
    })
    .await
    .expect("a file row")
}

async fn start_with_files(app: &Application, user: &User, agent: &User, file_ids: &[Uuid]) -> TestResponse {
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Look at these", "file_ids": file_ids, "agent_id": agent.id }))
        .acting_as(user)
        .await
}

// GIVEN a member
// WHEN the member uploads a text file under 1 MiB, and asks for an upload of a text file over 1 MiB
// THEN the file is stored as text/plain with its original name and the oversized one is 422
#[laravel::test]
async fn a_text_file_uploads_as_text_plain_up_to_one_mib(app: Application) {
    http::fake_default_disk();
    let ada = a_user("ada@example.com").await;
    a_workspace(&ada, "acme").await;

    let upload = request_upload(&app, &ada, "text/plain", 20).await;
    put_bytes(&app, &upload, 20).await;
    let file = confirm(&app, &ada, &upload["path"], "main.rs", "text/plain")
        .await
        .assert_created()
        .json();

    assert_eq!(file["mime"], "text/plain");
    assert_eq!(file["name"], "main.rs");
    app.post("/api/workspaces/acme/uploads")
        .json(json!({ "mime": "text/plain", "size": TEXT_LIMIT_BYTES + 1 }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["size"]);
}

// GIVEN an image over 5 MiB, a text file over 1 MiB, a PDF, a file of another workspace and eleven small files
// WHEN a member starts a session or sends a message with each of them
// THEN every one is 422 on file_ids and nothing is stored
#[laravel::test]
async fn a_prompt_refuses_files_that_break_the_attachment_rules(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let globex = a_workspace(&ada, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;
    let mut refused = vec![
        vec![a_file(&acme, &ada, "image/png", SESSION_IMAGE_LIMIT_BYTES + 1).await.id],
        vec![a_file(&acme, &ada, "text/plain", TEXT_LIMIT_BYTES + 1).await.id],
        vec![a_file(&acme, &ada, "application/pdf", 10).await.id],
        vec![a_file(&globex, &ada, "image/png", 10).await.id],
    ];
    let mut eleven = Vec::new();
    for _ in 0..=MAX_ATTACHMENTS_PER_MESSAGE {
        eleven.push(a_file(&acme, &ada, "text/plain", 10).await.id);
    }
    refused.push(eleven);

    for file_ids in &refused {
        start_with_files(&app, &ada, &builder, file_ids)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
        app.post(format!("{}/messages", session_target(&session)))
            .json(json!({ "text": "More", "file_ids": file_ids }))
            .acting_as(&ada)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
    }

    assert_eq!(AgentSession::query().count().await.expect("a count"), 1);
    assert_eq!(SessionEntry::query().count().await.expect("a count"), 1);
}

// GIVEN a png and a text file uploaded by a member
// WHEN the member starts a session with both, and then tries to attach the png again
// THEN the prompt entry lists both attachments, each file links to that entry and survives the sweep
// AND the second attachment is 422
#[laravel::test]
async fn attachments_link_to_their_prompt_entry(app: Application) {
    http::fake_default_disk();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let png = an_uploaded_file(&app, &ada, "shot.png", "image/png", 30).await;
    let text = an_uploaded_file(&app, &ada, "log.txt", "text/plain", 20).await;
    let file_ids = [png["file_id"].clone(), text["file_id"].clone()];

    let response = app
        .post(sessions_url("acme"))
        .json(json!({ "text": "Look", "file_ids": file_ids, "agent_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_created()
        .json();

    let detail = app
        .get(session_target(&response))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    let entry = &detail["entries"][0];
    assert_eq!(
        entry["attachments"],
        json!([
            { "file_id": png["file_id"], "name": "shot.png", "mime": "image/png", "size_bytes": 30 },
            { "file_id": text["file_id"], "name": "log.txt", "mime": "text/plain", "size_bytes": 20 },
        ])
    );
    db::query!("UPDATE files SET created_at = now() - interval '3 days'")
        .statement()
        .await
        .expect("an update");
    sweep_files().await.expect("a sweep");
    for file in [&png, &text] {
        let row = http::file_with_id(file).await;
        assert_eq!(
            row.session_entry_id.map(|id| id.to_string()),
            entry["entry_id"].as_str().map(str::to_owned)
        );
        assert!(row.deleted_at.is_none());
    }
    app.post(format!("{}/messages", session_target(&response)))
        .json(json!({ "text": "Again", "file_ids": [png["file_id"]] }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["file_ids"]);
}

pub(crate) async fn delegated_session(app: &Application, ada: &User) -> Value {
    let sessions = app.get(sessions_url("acme")).acting_as(ada).await.assert_ok().json();
    assert_eq!(sessions.as_array().expect("a list").len(), 1);

    sessions[0].clone()
}

// GIVEN an issue and an agent whose runner is online, then one whose runner is offline
// WHEN a member delegates the issue to each
// THEN each gets an idle session of the issue's project, titled "PAY-1: <title>" or "PAY-2: <title>",
// with the issue prompt queued, and the summary names the issue
#[laravel::test]
async fn delegating_an_issue_opens_an_idle_session_with_a_queued_prompt(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let (online, offline) = (
        an_agent_with_runner(&acme, "Online").await,
        an_agent_with_runner(&acme, "Offline").await,
    );
    let registry = laravel::resolve::<RunnerRegistry>().await.expect("a registry");
    let (sender, _closed) = tokio::sync::mpsc::channel(1);
    registry.register(
        RunnerKey {
            workspace_id: acme.id,
            user_id: online.id,
        },
        sender,
    );
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let first = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let second = an_issue(&app, "acme", &project, &ada, "Fix the logout").await;

    app.patch(issue_url("acme", &project, &first))
        .json(json!({ "delegate_id": online.id }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session = delegated_session(&app, &ada).await;
    assert_eq!(session["runner"]["is_online"], true);
    app.patch(issue_url("acme", &project, &second))
        .json(json!({ "delegate_id": offline.id }))
        .acting_as(&ada)
        .await
        .assert_ok();

    let sessions = app.get(sessions_url("acme")).acting_as(&ada).await.assert_ok().json();
    for (title, key, agent, is_online) in [
        ("PAY-1: Fix the login", "PAY-1", "Online", true),
        ("PAY-2: Fix the logout", "PAY-2", "Offline", false),
    ] {
        let listed = sessions
            .as_array()
            .expect("a list")
            .iter()
            .find(|session| session["title"] == title)
            .expect("a delegated session");
        assert_eq!(listed["agent"]["name"], agent);
        assert_eq!(listed["runner"]["is_online"], is_online);
        assert_eq!(listed["issue"]["key"], key);
        assert_eq!(listed["project"]["key"], "PAY");
        let detail = app.get(session_target(listed)).acting_as(&ada).await.assert_ok().json();
        assert_eq!(detail["status"], "idle");
        assert_eq!(detail["entries"][0]["is_queued"], true);
        assert!(
            detail["entries"][0]["text"]
                .as_str()
                .expect("a text")
                .starts_with(title)
        );
    }
}

// GIVEN an Assistant without a runner
// WHEN Ada mentions it twice on PAY-1
// THEN both comments queue prompts in the same issue session
#[laravel::test]
async fn mentions_start_and_continue_an_assistant_session(app: Application) {
    let queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    a_workspace(&ada, "acme").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let agent = an_assistant(&app, &ada, "https://example.com/v1").await;
    let agent_id = agent["user_id"].as_str().expect("an agent");

    for text in ["Review the issue", "Suggest a fix"] {
        let body = format!("[[user:{agent_id}]] {text}");
        http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": body })).await;
    }

    let sessions = AgentSession::query().get().await.expect("sessions");
    assert_eq!(sessions.len(), 1);
    let session = &sessions[0];
    assert_eq!(json!(session.issue_id), issue["issue_id"]);
    assert!(session.provider_id.is_some());
    queue.assert_pushed_where::<RunAssistant>(|job| job.session_id == session.id);
    app.delete("/api/workspaces/acme")
        .acting_as(&ada)
        .await
        .assert_no_content();
    RunAssistant {
        workspace_id: session.workspace_id,
        session_id: session.id,
    }
    .handle()
    .await
    .expect("skip a deleted workspace");
    assert_eq!(
        SessionEntry::query()
            .filter(SessionEntry::session_id.eq(session.id) & SessionEntry::sent_at.is_null())
            .count()
            .await
            .expect("prompts"),
        2
    );
}

// GIVEN an issue delegated to an agent, whose first session is closed and whose second is open
// WHEN a member comments mentioning the agent
// THEN the comment becomes a queued prompt of the open session only
#[laravel::test]
async fn a_mention_continues_the_agents_open_session_on_the_issue(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    go_online(&acme, &builder).await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let url = issue_url("acme", &project, &issue);
    for delegate in [json!(builder.id), Value::Null, json!(builder.id)] {
        app.patch(&url)
            .json(json!({ "delegate_id": delegate }))
            .acting_as(&ada)
            .await
            .assert_ok();
        db::query!("UPDATE session_entries SET sent_at = now()")
            .statement()
            .await
            .expect("an update");
    }
    let mut sessions = AgentSession::query()
        .order_by(AgentSession::id.asc())
        .get()
        .await
        .expect("sessions");
    assert_eq!(sessions.len(), 2);
    let open = sessions.pop().expect("a session");
    let open_id = open.id;
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id != {open_id}")
        .statement()
        .await
        .expect("an update");
    let mention = format!("[[user:{}]] please add tests", builder.id);

    http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": mention })).await;

    let entries = SessionEntry::query()
        .order_by(SessionEntry::id.asc())
        .get()
        .await
        .expect("entries");
    let continued: Vec<_> = entries.iter().filter(|entry| entry.session_id == open.id).collect();
    assert_eq!(continued.len(), 2);
    let text = continued[1].body["text"].as_str().expect("a prompt");
    assert!(text.starts_with("@Builder please add tests"));
    assert!(text.ends_with("/acme/issue/PAY-1"));
    assert!(continued[1].sent_at.is_none());
    assert_eq!(entries.len(), 3);
}

// GIVEN an issue, an agent "Builder" whose runner is offline and an agent "Scout" without a runner
// WHEN a member comments mentioning both, then mentions Builder again,
// and then delegates the issue to Builder, clears the delegate and delegates again
// THEN each agent has one open session on the issue, and every prompt waits
// AND Builder's session holds the first mention, the second and then one delegation prompt
#[laravel::test]
async fn work_for_an_offline_agent_waits_in_one_session(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let scout = create!(User {
        name: "Scout",
        email: "scout@agents.invalid",
        kind: UserKind::Agent,
    })
    .await
    .expect("an agent");
    join(&acme, &scout, "member").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let both = format!("[[user:{}]] [[user:{}]] please add tests", builder.id, scout.id);
    let again = format!("[[user:{}]] and docs", builder.id);

    for body in [&both, &again] {
        http::a_comment(&app, "acme", &project, &issue, &ada, json!({ "body": body })).await;
    }
    for delegate in [json!(builder.id), Value::Null, json!(builder.id)] {
        app.patch(issue_url("acme", &project, &issue))
            .json(json!({ "delegate_id": delegate }))
            .acting_as(&ada)
            .await
            .assert_ok();
    }

    let sessions = AgentSession::query().get().await.expect("sessions");
    assert_eq!(sessions.len(), 2);
    assert!(sessions.iter().all(|session| session.closed_at.is_none()));
    let entries = SessionEntry::query()
        .order_by(SessionEntry::id.asc())
        .get()
        .await
        .expect("entries");
    assert!(entries.iter().all(|entry| entry.sent_at.is_none()));
    assert_eq!(entries.len(), 4);
    let session_id = sessions
        .iter()
        .find(|session| session.agent_id == builder.id)
        .expect("Builder's session")
        .id;
    let queued: Vec<_> = entries.iter().filter(|entry| entry.session_id == session_id).collect();
    assert_eq!(queued.len(), 3);
    assert!(
        queued[1].body["text"]
            .as_str()
            .expect("a text")
            .starts_with("@Builder and docs")
    );
    assert_eq!(queued[2].body["is_delegation"], true);
    let detail = app
        .get(session_target(&json!({ "session_id": session_id })))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();
    assert_eq!(detail["entries"][2].get("is_delegation"), None);
}

// GIVEN a session of an agent whose runner is offline
// WHEN a member patches its model, and starts a session with an effort
// THEN both are 422 and the model stays unset
#[laravel::test]
async fn model_and_effort_cannot_change_while_the_runner_is_offline(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "Hello").await;

    app.patch(session_target(&session))
        .json(json!({ "model": "fast", "effort": null }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hi", "file_ids": [], "agent_id": builder.id, "effort": "low" }))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert_eq!(session_row(&session).await.model, None);
}

// GIVEN a file attached to a session prompt
// WHEN its uploader deletes it
// THEN the answer is 422 on file_id and the file row stays
#[laravel::test]
async fn a_file_attached_to_a_session_cannot_be_deleted(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let file = a_file(&acme, &ada, "text/plain", 10).await;
    start_with_files(&app, &ada, &builder, &[file.id])
        .await
        .assert_status(201);

    app.delete(format!("/api/workspaces/acme/files/{}", file.id))
        .acting_as(&ada)
        .await
        .assert_unprocessable();

    assert!(File::find(file.id).await.expect("a query").is_some());
}

// GIVEN projects in "acme" and "beta"
// WHEN a member starts a session without a project, and with the other workspace's project
// THEN the first is created with no project and the second is 422 on project_id
#[laravel::test]
async fn a_session_project_is_optional_but_must_belong_to_the_workspace(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&ada, "beta").await;
    let foreign = a_project(&app, "beta", &ada, "FOR").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;

    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_created();
    app.post(sessions_url("acme"))
        .json(json!({ "text": "Hello", "file_ids": [], "agent_id": builder.id, "project_id": foreign["project_id"] }))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["project_id"]);

    assert_eq!(AgentSession::query().count().await.expect("a count"), 1);
    assert!(
        AgentSession::query()
            .first()
            .await
            .expect("a row")
            .expect("a session")
            .project_id
            .is_none()
    );
}

// GIVEN a session
// WHEN a member starts and prompts with 100,000 characters, and then with 100,001
// THEN 100,000 is accepted and 100,001 is 422 on text, on start and on messages
#[laravel::test]
async fn a_prompt_is_capped_at_100000_characters(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let start_with = |text: String| {
        app.post(sessions_url("acme"))
            .json(json!({ "text": text, "file_ids": [], "agent_id": builder.id }))
            .acting_as(&ada)
    };

    start_with("a".repeat(100_000)).await.assert_created();
    start_with("a".repeat(100_001))
        .await
        .assert_unprocessable()
        .assert_invalid(&["text"]);
    let session = start(&app, &ada, &builder, "Hello").await;

    for (length, accepted) in [(100_000, true), (100_001, false)] {
        let response = app
            .post(format!("{}/messages", session_target(&session)))
            .json(json!({ "text": "a".repeat(length), "file_ids": [] }))
            .acting_as(&ada)
            .await;
        if accepted {
            response.assert_status(202);
        } else {
            response.assert_unprocessable().assert_invalid(&["text"]);
        }
    }
}

// GIVEN a png attached to a session prompt
// WHEN a member claims it as an issue reference, and a reference row is left on it past the sweep window
// THEN the claim is 422 on file_id, and the sweep deletes the row but keeps the file live
#[laravel::test]
async fn a_session_attachment_is_never_claimed_or_swept_as_a_reference(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Pay").await;
    let file = a_file(&acme, &ada, "image/png", 10).await;
    start_with_files(&app, &ada, &builder, &[file.id])
        .await
        .assert_status(201);

    app.post(format!(
        "/api/workspaces/acme/projects/{}/issues/{}/references",
        issue["project_id"].as_str().expect("a project id"),
        issue["issue_id"].as_str().expect("an issue id")
    ))
    .json(json!({ "file_id": file.id }))
    .acting_as(&ada)
    .await
    .assert_unprocessable()
    .assert_invalid(&["file_id"]);

    create!(Reference {
        workspace_id: acme.id,
        file_id: Some(file.id),
        name: "shot.png",
        kind: ReferenceKind::Image,
        added_by: ada.id,
    })
    .await
    .expect("a reference row");
    app.travel(2.days());
    sweep_files().await.expect("a sweep");

    let row = File::find(file.id).await.expect("a query").expect("a file row");
    assert!(row.deleted_at.is_none());
}

fn message_url(session: &Value, entry_id: &str) -> String {
    format!("{}/messages/{entry_id}", session_target(session))
}

pub(crate) async fn set_session_status(session: &Value, status: &str) {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
    db::query!("UPDATE agent_sessions SET status = {status} WHERE id = {session_id}")
        .statement()
        .await
        .expect("a status");
}

pub(crate) async fn close_session(session: &Value) {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
    db::query!("UPDATE agent_sessions SET status = 'closed', closed_at = now() WHERE id = {session_id}")
        .statement()
        .await
        .expect("a closed session");
}

async fn set_steer(entry_id: &str, steer: &str) {
    let entry_id: Uuid = entry_id.parse().expect("a uuid");
    db::query!("UPDATE session_entries SET steer = {steer} WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a steer mark");
}

async fn mark_taken(entry_id: &str) {
    let entry_id: Uuid = entry_id.parse().expect("a uuid");
    db::query!("UPDATE session_entries SET sent_at = now() WHERE id = {entry_id}")
        .statement()
        .await
        .expect("a sent prompt");
}

async fn entry_row(entry_id: &str) -> Option<SessionEntry> {
    SessionEntry::find(entry_id.parse::<Uuid>().expect("a uuid"))
        .await
        .expect("a query")
}

async fn working_session(app: &Application, ada: &User, acme: &Workspace, builder: &User) -> Value {
    let session = start(app, ada, builder, "A").await;
    go_online(acme, builder).await;
    set_session_status(&session, "running").await;

    session
}

async fn first_entry_id(app: &Application, user: &User, session: &Value) -> String {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    detail["entries"][0]["entry_id"]
        .as_str()
        .expect("an entry id")
        .to_owned()
}

pub(crate) async fn send_message(app: &Application, user: &User, session: &Value, body: Value) -> TestResponse {
    app.post(format!("{}/messages", session_target(session)))
        .json(body)
        .acting_as(user)
        .await
}

pub(crate) async fn queue(app: &Application, user: &User, session: &Value, text: &str) -> Value {
    send_message(app, user, session, json!({ "text": text, "file_ids": [] }))
        .await
        .assert_status(202)
        .json()
}

async fn waiting_order(app: &Application, user: &User, session: &Value) -> Vec<(String, i64)> {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();
    let mut waiting: Vec<(i64, String, String)> = detail["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .filter(|entry| entry["is_queued"] == true)
        .map(|entry| {
            (
                entry["queue_position"].as_i64().expect("a position"),
                entry["entry_id"].as_str().expect("an id").to_owned(),
                entry["text"].as_str().expect("a text").to_owned(),
            )
        })
        .collect();
    waiting.sort();

    waiting
        .into_iter()
        .map(|(position, _, text)| (text, position))
        .collect()
}

fn order(items: &[(&str, i64)]) -> Vec<(String, i64)> {
    items
        .iter()
        .map(|(text, position)| ((*text).to_owned(), *position))
        .collect()
}

async fn each_message_endpoint(app: &Application, user: &User, session: &Value, entry_id: &str) -> Vec<TestResponse> {
    let url = message_url(session, entry_id);

    vec![
        app.patch(&url)
            .json(json!({ "text": "Changed", "file_ids": [] }))
            .acting_as(user)
            .await,
        app.patch(&url).json(json!({ "position": 0 })).acting_as(user).await,
        app.delete(&url).acting_as(user).await,
        app.post(format!("{url}/steer")).acting_as(user).await,
    ]
}

// GIVEN a running session with an online runner and waiting prompt A at position 0
// WHEN Ada sends "Use staging." with mode steer
// THEN the answer is 202 with steer "requested", position -1 and is_queued true
// AND the waiting prompts read "Use staging." then A
#[laravel::test]
async fn a_steer_send_to_a_working_agent_goes_to_the_front(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;

    let entry = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "Use staging.", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json();

    assert_eq!(entry["steer"], "requested");
    assert_eq!(entry["queue_position"], -1);
    assert_eq!(entry["is_queued"], true);
    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("Use staging.", -1), ("A", 0)])
    );
}

// GIVEN a running session with an online runner and waiting A at 0 and B at 1, B written by Ada
// WHEN Ben steers B now
// THEN the answer is 200 with steer "requested" and position -1
#[laravel::test]
async fn any_member_can_steer_a_waiting_message_now(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = queue(&app, &ada, &session, "B").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    let entry = app
        .post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ben)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["steer"], "requested");
    assert_eq!(entry["queue_position"], -1);
    assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("B", -1), ("A", 0)]));
}

// GIVEN a prompt the agent already took
// WHEN Ada steers it now, edits it, moves it and removes it
// THEN each answer is 409 "The agent already took this message."
#[laravel::test]
async fn every_action_on_a_taken_message_is_409(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    mark_taken(&entry_id).await;

    for response in each_message_endpoint(&app, &ada, &session, &entry_id).await {
        response.assert_status(409);
        assert!(response.text().contains("The agent already took this message."));
    }
    assert!(entry_row(&entry_id).await.is_some());
}

// GIVEN Ben wrote A with file f1, and f2 is Ada's unattached upload
// WHEN Ada edits A with the text "Fixed text" and the files f1 then f2
// THEN the answer is 200 with that text, f1 then f2 as attachments and Ada as the author
// AND f2 belongs to A
#[laravel::test]
async fn an_edit_by_another_member_keeps_the_files_and_makes_the_editor_the_author(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ben, "text/plain", 10).await;
    let f2 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ben, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;

    let entry = app
        .patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Fixed text", "file_ids": [f1.id, f2.id] }))
        .acting_as(&ada)
        .await
        .assert_ok()
        .json();

    assert_eq!(entry["text"], "Fixed text");
    assert_eq!(entry["attachments"][0]["file_id"], json!(f1.id));
    assert_eq!(entry["attachments"][1]["file_id"], json!(f2.id));
    assert_eq!(entry["attachments"].as_array().expect("attachments").len(), 2);
    assert_eq!(entry["author"]["user_id"], json!(ada.id));
    assert_eq!(
        File::find_or_fail(f2.id).await.expect("a file").session_entry_id,
        Some(entry_id.parse().expect("a uuid"))
    );
}

// GIVEN a running session with an online runner and a prompt whose steer is "requested"
// WHEN Ada edits, moves and removes it
// THEN each answer is 409 "This message is being steered." and the prompt is unchanged
#[laravel::test]
async fn a_message_being_steered_cannot_be_changed(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    set_steer(&entry_id, "requested").await;

    for response in each_message_endpoint(&app, &ada, &session, &entry_id)
        .await
        .into_iter()
        .take(3)
    {
        response.assert_status(409);
        assert!(response.text().contains("This message is being steered."));
    }

    let row = entry_row(&entry_id).await.expect("the prompt");
    assert_eq!(row.body["text"], "A");
    assert_eq!(row.steer, Some(SteerState::Requested));
}

// GIVEN waiting A, B and C
// WHEN Ada moves C to position 0
// THEN the answer is 200 and the waiting prompts read C, A, B at positions 0, 1, 2
#[laravel::test]
async fn a_move_renumbers_the_waiting_prompts(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    queue(&app, &ada, &session, "B").await;
    let entry_id = queue(&app, &ada, &session, "C").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    app.patch(message_url(&session, &entry_id))
        .json(json!({ "position": 0 }))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("C", 0), ("A", 1), ("B", 2)])
    );
}

// GIVEN A has file f1
// WHEN Ada removes A
// THEN the answer is 204, A is gone, f1 belongs to no entry and the workspace's sync id moved
#[laravel::test]
async fn removing_a_waiting_message_deletes_it_and_frees_its_files(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let f1 = a_file(&acme, &ada, "text/plain", 10).await;
    let session = start_with_files(&app, &ada, &builder, &[f1.id])
        .await
        .assert_created()
        .json();
    let entry_id = first_entry_id(&app, &ada, &session).await;
    let before = last_sync_id(&acme).await;

    app.delete(message_url(&session, &entry_id))
        .acting_as(&ada)
        .await
        .assert_no_content();

    assert!(entry_row(&entry_id).await.is_none());
    assert_eq!(File::find_or_fail(f1.id).await.expect("a file").session_entry_id, None);
    assert_eq!(last_sync_id(&acme).await, before + 1);
}

// GIVEN waiting prompt A in workspace "acme" and a second session of "acme"
// WHEN Eve, a member of another workspace, calls each message endpoint on A
// AND Ada calls each with A's id under the second session
// THEN every answer is 404
// AND Ada's own edit of A under its own session is 200
#[laravel::test]
async fn message_endpoints_are_scoped_to_the_workspace_and_session(app: Application) {
    let ada = a_user("ada@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&eve, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = start(&app, &ada, &builder, "A").await;
    let other = start(&app, &ada, &builder, "Elsewhere").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;

    for response in each_message_endpoint(&app, &eve, &session, &entry_id).await {
        response.assert_status(404);
    }
    for response in each_message_endpoint(&app, &ada, &other, &entry_id).await {
        response.assert_status(404);
    }
    assert!(entry_row(&entry_id).await.is_some());
    app.patch(message_url(&session, &entry_id))
        .json(json!({ "text": "Still here", "file_ids": [] }))
        .acting_as(&ada)
        .await
        .assert_ok();
}

// GIVEN Ben's waiting A, a file on another entry, Ben's unattached upload and a file of another workspace
// WHEN Ada edits A to attach each of them
// THEN every answer is 422 on file_ids and A keeps its files
#[laravel::test]
async fn an_edit_cannot_attach_files_it_does_not_own(app: Application) {
    let ada = a_user("ada@example.com").await;
    let ben = a_user("ben@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let globex = a_workspace(&eve, "globex").await;
    join(&acme, &ben, "member").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let on_other_entry = a_file(&acme, &ada, "text/plain", 10).await;
    start_with_files(&app, &ada, &builder, &[on_other_entry.id])
        .await
        .assert_created();
    let session = start(&app, &ada, &builder, "A").await;
    let entry_id = first_entry_id(&app, &ada, &session).await;
    let bens_upload = a_file(&acme, &ben, "text/plain", 10).await;
    let elsewhere = a_file(&globex, &eve, "text/plain", 10).await;

    for file in [&on_other_entry, &bens_upload, &elsewhere] {
        app.patch(message_url(&session, &entry_id))
            .json(json!({ "text": "Changed", "file_ids": [file.id] }))
            .acting_as(&ada)
            .await
            .assert_unprocessable()
            .assert_invalid(&["file_ids"]);
    }

    assert_eq!(entry_row(&entry_id).await.expect("the prompt").body["text"], "A");
}

// GIVEN a running session with an online runner and waiting A
// WHEN Ada sends steers S1 and S2, queues C and then steers C now
// THEN the waiting prompts read S1, S2, C, A so the steers go out in the order they were sent
#[laravel::test]
async fn steers_keep_the_order_they_were_sent_in(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    for text in ["S1", "S2"] {
        send_message(
            &app,
            &ada,
            &session,
            json!({ "text": text, "file_ids": [], "mode": "steer" }),
        )
        .await
        .assert_status(202);
    }
    let entry_id = queue(&app, &ada, &session, "C").await["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    app.post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&ada)
        .await
        .assert_ok();

    assert_eq!(
        waiting_order(&app, &ada, &session).await,
        order(&[("S1", -1), ("S2", 0), ("C", 1), ("A", 2)])
    );
}

async fn stop(app: &Application, user: &User, session: &Value) -> TestResponse {
    app.post(format!("{}/stop", session_target(session)))
        .acting_as(user)
        .await
}

async fn release(app: &Application, user: &User, session: &Value) -> TestResponse {
    app.post(format!("{}/release", session_target(session)))
        .acting_as(user)
        .await
}

async fn stop_entry(session: &Value) -> SessionEntry {
    let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");

    SessionEntry::first_where(SessionEntry::session_id.eq(session_id) & SessionEntry::kind.eq(SessionEntryKind::Stop))
        .await
        .expect("a query")
        .expect("a stop entry")
}

async fn held_session(app: &Application, ada: &User, acme: &Workspace, builder: &User, is_settled: bool) -> Value {
    let session = working_session(app, ada, acme, builder).await;
    queue(app, ada, &session, "B").await;
    stop(app, ada, &session).await.assert_status(204);
    if is_settled {
        let session_id: Uuid = session["session_id"].as_str().expect("an id").parse().expect("a uuid");
        set_session_status(&session, "idle").await;
        db::query!(
            "UPDATE session_entries SET body = body || jsonb_build_object('is_pending', false) WHERE session_id = {session_id} AND kind = 'stop'"
        )
        .statement()
        .await
        .expect("a settled stop");
    }

    session
}

fn stop_flags(holds_queue: bool, is_pending: bool) -> Value {
    json!({ "holds_queue": holds_queue, "is_pending": is_pending })
}

// GIVEN a running session with an online runner, and waiting B marked as a steer that is not sent yet
// WHEN Ada stops it
// THEN the answer is 204 and one stop entry by Ada has a sent time and both flags true
// AND B is still waiting with no steer mark
#[laravel::test]
async fn a_stop_holds_the_queue_and_clears_unsent_steers(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let entry_id = send_message(
        &app,
        &ada,
        &session,
        json!({ "text": "B", "file_ids": [], "mode": "steer" }),
    )
    .await
    .assert_status(202)
    .json()["entry_id"]
        .as_str()
        .expect("an id")
        .to_owned();

    stop(&app, &ada, &session).await.assert_status(204);

    let entry = stop_entry(&session).await;
    assert_eq!(entry.body, stop_flags(true, true));
    assert_eq!(entry.author_id, Some(ada.id));
    assert!(entry.sent_at.is_some());
    let waiting = entry_row(&entry_id).await.expect("B");
    assert!(waiting.sent_at.is_none() && waiting.steer.is_none());
}

// GIVEN an idle session, an error session, a running session that is stopped once, and a closed session
// WHEN Ada stops each, and releases the closed one
// THEN the idle and error ones are 409 "The session is not running."
// AND the second stop is 409 "The session is already stopping."
// AND both calls on the closed session are 409
#[laravel::test]
async fn a_stop_needs_a_running_session_that_is_not_stopping(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let idle = start(&app, &ada, &builder, "A").await;
    let failed = start(&app, &ada, &builder, "A").await;
    set_session_status(&failed, "error").await;
    let running = working_session(&app, &ada, &acme, &builder).await;
    let closed = start(&app, &ada, &builder, "A").await;
    close_session(&closed).await;

    for session in [&idle, &failed] {
        let response = stop(&app, &ada, session).await;
        response.assert_status(409);
        assert!(response.text().contains("The session is not running."));
    }
    stop(&app, &ada, &running).await.assert_status(204);
    let response = stop(&app, &ada, &running).await;
    response.assert_status(409);
    assert!(response.text().contains("The session is already stopping."));
    stop(&app, &ada, &closed).await.assert_status(409);
    release(&app, &ada, &closed).await.assert_status(409);
}

// GIVEN a running session of acme
// WHEN Eve, a member of globex only, stops and releases it, by acme's slug and by her own
// THEN every answer is 404 and the session has no stop entry
// AND Ada's own stop of it is 204
#[laravel::test]
async fn stop_and_release_are_scoped_to_the_workspace(app: Application) {
    let ada = a_user("ada@example.com").await;
    let eve = a_user("eve@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    a_workspace(&eve, "globex").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = working_session(&app, &ada, &acme, &builder).await;
    let session_id = session["session_id"].as_str().expect("an id");

    for action in ["stop", "release"] {
        post_is_not_found(&app, &eve, &format!("{}/{action}", session_target(&session))).await;
        post_is_not_found(&app, &eve, &format!("{}/{session_id}/{action}", sessions_url("globex"))).await;
    }

    let entries = SessionEntry::query().get().await.expect("entries");
    assert!(entries.iter().all(|entry| entry.kind != SessionEntryKind::Stop));
    stop(&app, &ada, &session).await.assert_status(204);
}

async fn post_is_not_found(app: &Application, user: &User, url: &str) {
    app.post(url).acting_as(user).await.assert_status(404);
}

// GIVEN a held session that has gone idle, and a held session whose stop is still pending
// WHEN Ada sends "C" in queue mode to the first, and "C" then "D" in steer mode to the second
// THEN both hold flags turn false and the second stop stays pending
// AND every new message waits with no steer mark behind A and B
#[laravel::test]
async fn a_new_message_releases_the_hold_and_only_queues(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let settled = held_session(&app, &ada, &acme, &builder, true).await;
    let pending = held_session(&app, &ada, &acme, &builder, false).await;

    queue(&app, &ada, &settled, "C").await;
    for text in ["C", "D"] {
        let steer = json!({ "text": text, "file_ids": [], "mode": "steer" });
        let sent = send_message(&app, &ada, &pending, steer).await;
        assert_eq!(sent.assert_status(202).json()["steer"], Value::Null);
    }

    assert_eq!(stop_entry(&settled).await.body, stop_flags(false, false));
    assert_eq!(stop_entry(&pending).await.body, stop_flags(false, true));
    assert_eq!(
        waiting_order(&app, &ada, &settled).await,
        order(&[("A", 0), ("B", 1), ("C", 2)])
    );
    assert_eq!(
        waiting_order(&app, &ada, &pending).await,
        order(&[("A", 0), ("B", 1), ("C", 2), ("D", 3)])
    );
}

async fn entry_id_by_text(app: &Application, user: &User, session: &Value, text: &str) -> String {
    let detail = app
        .get(session_target(session))
        .acting_as(user)
        .await
        .assert_ok()
        .json();

    detail["entries"]
        .as_array()
        .expect("entries")
        .iter()
        .find(|entry| entry["text"] == text)
        .and_then(|entry| entry["entry_id"].as_str())
        .expect("an entry id")
        .to_owned()
}

// GIVEN a held session on an issue, started by delegating the issue to an agent
// WHEN the agent comments mentioning itself, and then Ada comments mentioning the agent
// THEN the agent's comment changes nothing and the session still holds
// AND Ada's comment releases the hold and waits as a prompt
#[laravel::test]
async fn only_a_members_mention_releases_the_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    go_online(&acme, &builder).await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    let issue = an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    app.patch(issue_url("acme", &project, &issue))
        .json(json!({ "delegate_id": builder.id }))
        .acting_as(&ada)
        .await
        .assert_ok();
    let session_id = AgentSession::query().get().await.expect("sessions")[0].id;
    let session = json!({ "session_id": session_id });
    set_session_status(&session, "running").await;
    stop(&app, &ada, &session).await.assert_status(204);
    let mention = json!({ "body": format!("[[user:{}]] please add tests", builder.id) });

    http::a_comment(&app, "acme", &project, &issue, &builder, mention.clone()).await;
    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
    assert_eq!(waiting_order(&app, &ada, &session).await.len(), 1);
    http::a_comment(&app, "acme", &project, &issue, &ada, mention).await;

    assert_eq!(stop_entry(&session).await.body["holds_queue"], false);
    assert_eq!(waiting_order(&app, &ada, &session).await.len(), 2);
}

// GIVEN a held session with waiting A and B
// WHEN its agent releases the queue, and steers B now
// THEN both answers are 403 and the session still holds
// AND the waiting messages stay in order
#[laravel::test]
async fn an_agent_cannot_lift_a_members_hold(app: Application) {
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let session = held_session(&app, &ada, &acme, &builder, true).await;
    let entry_id = entry_id_by_text(&app, &ada, &session, "B").await;

    release(&app, &builder, &session).await.assert_status(403);
    app.post(format!("{}/steer", message_url(&session, &entry_id)))
        .acting_as(&builder)
        .await
        .assert_status(403);

    assert_eq!(stop_entry(&session).await.body["holds_queue"], true);
    assert_eq!(waiting_order(&app, &ada, &session).await, order(&[("A", 0), ("B", 1)]));
}

// An assistant cannot start a build agent, leave its chat's project or read a private address.
// GIVEN a chat in project PAY, an issue in project OPS, a Builder, and an app that allows private MCP servers
// WHEN the provider asks to delegate on issue_update and issue_create, to read the OPS issue,
// and to fetch https://127.0.0.1/
// THEN both delegations are refused with a request to ask a person
// AND no issue was made or delegated, and no session started for the Builder
// AND the OPS issue is not found and the address is refused
#[laravel::test(app = app_allowing_private_urls)]
async fn an_assistant_is_refused_delegation_other_projects_and_private_addresses(app: Application) {
    let _queue = queue::fake();
    let ada = a_user("ada@example.com").await;
    let acme = a_workspace(&ada, "acme").await;
    let builder = an_agent_with_runner(&acme, "Builder").await;
    let project = a_project(&app, "acme", &ada, "PAY").await;
    an_issue(&app, "acme", &project, &ada, "Fix the login").await;
    let other = a_project(&app, "acme", &ada, "OPS").await;
    an_issue(&app, "acme", &other, &ada, "Rotate the keys").await;
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}/v1", listener.local_addr().expect("an address"));
    let results = Arc::new(Mutex::new(Vec::new()));
    let seen = results.clone();
    let delegate = builder.id.to_string();
    let handler = move |Json(request): Json<Value>| async move {
        let messages = request["messages"].as_array().expect("messages");
        let replies: Vec<String> = messages
            .iter()
            .filter(|message| message["role"] == "tool")
            .map(|message| message["content"].as_str().expect("a tool result").to_owned())
            .collect();
        if !replies.is_empty() {
            *seen.lock().expect("the results") = replies;
            return "data: {\"choices\":[{\"delta\":{\"content\":\"Done\"}}]}\n\ndata: [DONE]\n\n".to_owned();
        }
        let calls = [
            ("issue_update", json!({"key":"PAY-1","delegate":delegate})),
            (
                "issue_create",
                json!({"project":"PAY","title":"Queue","type":"task","delegate":delegate}),
            ),
            ("issue_get", json!({"key":"OPS-1"})),
            ("web_fetch", json!({"url":"https://127.0.0.1/"})),
        ];
        let calls: Vec<Value> = calls
            .iter()
            .enumerate()
            .map(|(index, (name, arguments))| {
                json!({"index":index,"id":format!("call_{index}"),"type":"function",
                    "function":{"name":name,"arguments":arguments.to_string()}})
            })
            .collect();
        format!(
            "data: {}\n\ndata: [DONE]\n\n",
            json!({"choices":[{"delta":{"tool_calls":calls}}]})
        )
    };
    let server = Router::new().route("/v1/chat/completions", post(handler));
    tokio::spawn(async move { axum::serve(listener, server).await });

    let agent = an_assistant(&app, &ada, &base).await;
    let session = app
        .post(sessions_url("acme"))
        .acting_as(&ada)
        .json(
            json!({"text":"Hand it over and read https://127.0.0.1/","file_ids":[],"agent_id":agent["user_id"],
            "project_id":project["project_id"]}),
        )
        .await
        .assert_created()
        .json();
    RunAssistant {
        workspace_id: acme.id,
        session_id: session_row(&session).await.id,
    }
    .handle()
    .await
    .expect("the assistant turn");

    let captured = results.lock().expect("the results").clone();
    assert!(captured[0].contains("Only a person can delegate"), "{}", captured[0]);
    assert!(captured[1].contains("Only a person can delegate"), "{}", captured[1]);
    assert!(captured[2].contains("Not found"), "{}", captured[2]);
    assert!(captured[3].contains("Only public https addresses"), "{}", captured[3]);

    assert_generated_prompt_cannot_fetch(&app, &ada, &agent, acme.id, &results).await;
    assert_eq!(Issue::query().count().await.expect("issues"), 2);
    let delegated = Issue::query()
        .filter(Issue::delegate_id.is_not_null())
        .count()
        .await
        .expect("issues");
    assert_eq!(delegated, 0);
    let started = AgentSession::query()
        .filter(AgentSession::agent_id.eq(builder.id))
        .count()
        .await
        .expect("sessions");
    assert_eq!(started, 0);
}

async fn assert_generated_prompt_cannot_fetch(
    app: &Application,
    ada: &User,
    agent: &Value,
    workspace_id: Uuid,
    results: &Mutex<Vec<String>>,
) {
    let generated = app
        .post(sessions_url("acme"))
        .acting_as(ada)
        .json(json!({"text":"Read https://127.0.0.1/", "file_ids":[], "agent_id":agent["user_id"]}))
        .await
        .assert_created()
        .json();
    let generated_id = session_row(&generated).await.id;
    let mut entry = SessionEntry::first_where(SessionEntry::session_id.eq(generated_id))
        .await
        .expect("lookup")
        .expect("prompt");
    let mut body = entry.body.clone();
    body["direct_human"] = json!(false);
    update!(entry { body }).await.expect("mark generated prompt");
    RunAssistant {
        workspace_id,
        session_id: generated_id,
    }
    .handle()
    .await
    .expect("generated turn");
    let captured = results.lock().expect("the results").clone();
    assert!(
        captured[3].contains("Ask the person to provide the address"),
        "{}",
        captured[3]
    );
}
