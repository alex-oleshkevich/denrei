#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

#[path = "../../client/tests/common/fake_http.rs"]
mod fake_http;

#[path = "../../client/tests/common/fake_mcp.rs"]
mod fake_mcp;

#[expect(dead_code, reason = "this test needs only Scratch")]
mod common;

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use common::Scratch;
use denrei_client::Client;
use denrei_client::login::{self as oauth, Credential};
use denrei_client::protocol::{
    ContextUsage, Entry, ErrorReason, MAX_BODY_BYTES, Prompt, QuotaState, QuotaWindow, State, SteerOutcome, StopReason,
    TokenUsage,
};
use denrei_client::protocol::{MAX_ENTRIES, McpConfig, McpServerConfig, McpStatusKind};
use denrei_runner::acp::{
    CUT_NOTE, Channels, Ending, MAX_RUN_BYTES, MAX_TOOL_TEXT_BYTES, MAX_TURN_BYTES, MAX_TURN_ENTRIES, Outbound, Steer,
    drive,
};
use denrei_runner::mcp::{Declared, Forwarder};
use denrei_runner::options::credential_key;
use denrei_runner::runner::Account;
use fake_http::{FakeHttp, fake_http, install_crypto_provider};
use fake_mcp::fake_mcp;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream, WriteHalf};
use tokio::sync::mpsc;
use tokio::task::yield_now;
use tokio::time::{Instant, sleep, timeout};
use url::Url;

const SESSION: &str = "0192f0a0-1111-7000-8000-000000000001";
const AGENT_SESSION: &str = "9a29a1cf-9d60-48a1-9dec-7da925eb7af1";
const CLAUDE: &str = include_str!("fixtures/claude.jsonl");
const CODEX: &str = include_str!("fixtures/codex.jsonl");
const CLAUDE_STEER: &str = include_str!("fixtures/claude-steer.jsonl");
const STEER_AGENT_SESSION: &str = "5f66edee-5a5e-471a-ae8c-7c9b43416725";
const SECOND_TOOL: &str = "tool:toolu_018L54Mkuq88mqbE65bnvzV1";
const SETTLE_MS: u64 = 50;
const STEER_WAIT_SECONDS: u64 = 10;
const STOP_WAIT_SECONDS: u64 = 35;
const IGNORED_CANCEL_PIPES_MS: u64 = 40_000;
const PIPE_BYTES: usize = 8 * 1024 * 1024;
const OUTBOUND_CAPACITY: usize = 1024;
const LIMIT: Duration = Duration::from_secs(60);
const BIG_TOOL_BYTES: usize = 2_097_152;
const BIG_REPLY_CHUNK_BYTES: usize = 65_536;
const BIG_REPLY_CHUNKS: usize = 24;
const FLIPS_PAST_THE_CAP: usize = 1_500;
const BIG_CHUNK_BYTES: usize = 12 * 1024 * 1024;
const BIG_CHUNKS: usize = 3;
const OFFLINE_URL: &str = "http://127.0.0.1:9";
const FAR_FUTURE_SECONDS: i64 = 32_503_680_000;
const OVER_MCP_PARAMS_BYTES: usize = 1_048_577;

struct Played {
    ending: Ending,
    ended_at: Instant,
    outbound: Vec<Outbound>,
    times: Vec<Instant>,
    requests: Vec<Value>,
}

type StateSummary = (State, Option<ErrorReason>, Option<StopReason>);

fn fixture(source: &str, first: usize, last: usize) -> Vec<Value> {
    source
        .lines()
        .skip(first)
        .take(last - first + 1)
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

fn claude_setup() -> Vec<Value> {
    fixture(CLAUDE, 0, 9)
}

fn prompt(prompt_id: &str, text: &str) -> Prompt {
    Prompt {
        session_id: SESSION.to_owned(),
        prompt_id: prompt_id.to_owned(),
        text: text.to_owned(),
        files: Vec::new(),
        model: None,
        effort: None,
        project_id: None,
    }
}

fn prompt_request(id: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": "session/prompt", "params": {} })
}

fn end_turn(id: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "end_turn" } })
}

fn cancelled(id: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": { "stopReason": "cancelled" } })
}

fn stop() -> Value {
    json!({ "release_stop": true })
}

fn expect_cancel() -> Value {
    json!({ "expect_notification": "session/cancel" })
}

fn update(update: Value) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/update", "params": { "sessionId": AGENT_SESSION, "update": update } })
}

fn chunk(text: &str) -> Value {
    update(json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": text } }))
}

fn thought(text: &str) -> Value {
    update(json!({ "sessionUpdate": "agent_thought_chunk", "content": { "type": "text", "text": text } }))
}

fn wait(milliseconds: u64) -> Value {
    json!({ "wait_ms": milliseconds })
}

struct Feeds {
    steers: Vec<Option<Steer>>,
    steer_sender: mpsc::UnboundedSender<Steer>,
    turn_sender: mpsc::UnboundedSender<Prompt>,
    stop_sender: mpsc::UnboundedSender<()>,
    late_prompts: Vec<Option<Prompt>>,
}

/// Sends one call, or every call of an array at once, and returns the first line that comes back.
async fn ask_agent_side(
    writer: &mut WriteHalf<DuplexStream>,
    lines: &mut mpsc::UnboundedReceiver<Value>,
    calls: &Value,
) -> Option<Value> {
    for call in calls.as_array().map_or(std::slice::from_ref(calls), Vec::as_slice) {
        writer.write_all(format!("{call}\n").as_bytes()).await.unwrap();
    }

    lines.recv().await
}

async fn replay(script: Vec<Value>, pipe: DuplexStream, mut feeds: Feeds) -> Vec<Value> {
    let (reader, mut writer) = tokio::io::split(pipe);
    let (line_sender, mut lines) = mpsc::unbounded_channel();
    let reading = tokio::spawn(async move {
        let mut reader = BufReader::new(reader).lines();
        while let Some(text) = reader.next_line().await.unwrap() {
            if line_sender.send(serde_json::from_str::<Value>(&text).unwrap()).is_err() {
                break;
            }
        }
    });
    let mut real_ids: HashMap<String, Value> = HashMap::new();
    let mut requests = Vec::new();

    for mut line in script {
        if let Some(milliseconds) = line.get("wait_ms").and_then(Value::as_u64) {
            sleep(Duration::from_millis(milliseconds)).await;
        } else if let Some(index) = line.get("release_steer").and_then(Value::as_u64) {
            let steer = feeds.steers[usize::try_from(index).unwrap()].take().unwrap();
            feeds.steer_sender.send(steer).unwrap();
        } else if line.get("release_stop").is_some() {
            feeds.stop_sender.send(()).unwrap();
        } else if let Some(index) = line.get("release_prompt").and_then(Value::as_u64) {
            let prompt = feeds.late_prompts[usize::try_from(index).unwrap()].take().unwrap();
            feeds.turn_sender.send(prompt).unwrap();
        } else if let Some(method) = line.get("expect_notification") {
            let Some(notification) = lines.recv().await else { break };

            assert_eq!(&notification["method"], method);
            requests.push(notification);
        } else if line.get("method").is_some() && line.get("id").is_some() {
            let Some(request) = lines.recv().await else { break };

            assert_eq!(request["method"], line["method"]);
            real_ids.insert(line["id"].to_string(), request["id"].clone());
            requests.push(request);
        } else if let Some(calls) = line.get("agent_request") {
            let Some(reply) = ask_agent_side(&mut writer, &mut lines, calls).await else {
                break;
            };

            requests.push(reply);
        } else {
            if let Some(id) = line.get("id") {
                line["id"] = real_ids[&id.to_string()].clone();
            }
            if writer.write_all(format!("{line}\n").as_bytes()).await.is_err() {
                break;
            }
        }
    }

    yield_now().await;
    reading.abort();
    let _ = reading.await;
    while let Ok(request) = lines.try_recv() {
        requests.push(request);
    }
    drop(feeds.turn_sender);

    requests
}

async fn play(script: Vec<Value>, prompts: Vec<Prompt>) -> Played {
    play_steered(script, prompts, Vec::new()).await
}

async fn play_steered(script: Vec<Value>, prompts: Vec<Prompt>, steers: Vec<Steer>) -> Played {
    play_fed(script, prompts, steers, Vec::new()).await
}

async fn play_fed(script: Vec<Value>, prompts: Vec<Prompt>, steers: Vec<Steer>, late_prompts: Vec<Prompt>) -> Played {
    play_in_directory(script, prompts, steers, late_prompts, Path::new("/work")).await
}

async fn play_in_directory(
    script: Vec<Value>,
    prompts: Vec<Prompt>,
    steers: Vec<Steer>,
    late_prompts: Vec<Prompt>,
    cwd: &Path,
) -> Played {
    play_forwarded(
        &forwarder(OFFLINE_URL, PathBuf::new()),
        script,
        prompts,
        steers,
        late_prompts,
        cwd,
    )
    .await
}

async fn play_forwarded(
    forwarder: &Forwarder,
    script: Vec<Value>,
    prompts: Vec<Prompt>,
    steers: Vec<Steer>,
    late_prompts: Vec<Prompt>,
    cwd: &Path,
) -> Played {
    let (drive_end, agent_end) = tokio::io::duplex(PIPE_BYTES);
    let (steer_sender, mut steer_receiver) = mpsc::unbounded_channel();
    let (stop_sender, mut stop_receiver) = mpsc::unbounded_channel();
    let (turn_sender, mut turns) = mpsc::unbounded_channel();
    for prompt in prompts {
        turn_sender.send(prompt).unwrap();
    }
    let feeds = Feeds {
        steers: steers.into_iter().map(Some).collect(),
        steer_sender,
        turn_sender,
        stop_sender,
        late_prompts: late_prompts.into_iter().map(Some).collect(),
    };
    let agent = tokio::spawn(replay(script, agent_end, feeds));
    let (reader, writer) = tokio::io::split(drive_end);

    let (outbound_sender, mut outbound_receiver) = mpsc::channel(OUTBOUND_CAPACITY);
    let driving = async {
        let ending = timeout(
            LIMIT,
            drive(
                reader,
                writer,
                SESSION,
                cwd,
                Channels {
                    turns: &mut turns,
                    steers: &mut steer_receiver,
                    stops: &mut stop_receiver,
                    outbound: &outbound_sender,
                    forwarder,
                },
            ),
        )
        .await
        .unwrap();
        drop(outbound_sender);

        (ending, Instant::now())
    };
    let collecting = async {
        let mut outbound = Vec::new();
        let mut times = Vec::new();
        while let Some(message) = outbound_receiver.recv().await {
            times.push(Instant::now());
            outbound.push(message);
        }

        (outbound, times)
    };
    let ((ending, ended_at), (outbound, times)) = tokio::join!(driving, collecting);

    Played {
        ending,
        ended_at,
        outbound,
        times,
        requests: agent.await.unwrap(),
    }
}

fn methods(played: &Played) -> Vec<&str> {
    played
        .requests
        .iter()
        .map(|request| request["method"].as_str().unwrap())
        .collect()
}

fn states(outbound: &[Outbound]) -> Vec<StateSummary> {
    outbound
        .iter()
        .filter_map(|message| match message {
            Outbound::State(state) => Some((state.state, state.error_reason, state.stop_reason)),
            _ => None,
        })
        .collect()
}

fn sent_entries(outbound: &[Outbound]) -> Vec<Vec<&Entry>> {
    outbound
        .iter()
        .filter_map(|message| match message {
            Outbound::Entries(entries) => Some(entries.entries.iter().collect()),
            _ => None,
        })
        .collect()
}

fn arrival_order(outbound: &[Outbound]) -> Vec<String> {
    let mut order: Vec<String> = Vec::new();
    for entry in sent_entries(outbound).into_iter().flatten() {
        if !order.contains(&entry.entry_id) {
            order.push(entry.entry_id.clone());
        }
    }

    order
}

fn latest(outbound: &[Outbound]) -> BTreeMap<String, Entry> {
    sent_entries(outbound)
        .into_iter()
        .flatten()
        .map(|entry| (entry.entry_id.clone(), entry.clone()))
        .collect()
}

fn reply_text(entries: &BTreeMap<String, Entry>, entry_id: &str) -> String {
    entries[entry_id].body["text"].as_str().unwrap().to_owned()
}

fn claude_replay() -> Vec<Value> {
    fixture(CLAUDE, 0, 85)
}

// GIVEN two completed Claude turns and one cancelled turn
// WHEN the runner receives the final prompt results
// THEN the first turn reports its tokens, context, elapsed time and the weekly quota reset
// AND the second turn reports only its own 13,470 microdollars and 33 output tokens
// AND the cancelled turn recovers its model counts from the zeroed result
#[tokio::test(start_paused = true)]
async fn claude_usage_is_reported_once_per_turn() {
    let mut script = fixture(CLAUDE, 0, 98);
    script.extend(fixture(CLAUDE, 100, 102));
    script.insert(85, wait(SETTLE_MS));
    let played = play(
        script,
        vec![prompt("p1", "one"), prompt("p2", "two"), prompt("p3", "three")],
    )
    .await;
    let mut usage = Vec::new();
    let mut windows = Vec::new();
    for event in &played.outbound {
        match event {
            Outbound::State(state) if state.state == State::Running => assert!(state.usage.is_none()),
            Outbound::State(state) => usage.push(state.usage.as_ref().unwrap()),
            Outbound::Quota(quota) => windows.extend_from_slice(&quota.windows),
            _ => {}
        }
    }

    assert_eq!(usage.len(), 3);
    assert_eq!(usage[0].prompt_id, "p1");
    assert_eq!(usage[0].active_ms, SETTLE_MS);
    assert_eq!(usage[0].cost_micro_usd, Some(40_763));
    assert_eq!(
        usage[0].context,
        Some(ContextUsage {
            used_tokens: 22_120,
            window_tokens: 1_000_000,
        })
    );
    assert_eq!(
        usage[0].tokens,
        Some(TokenUsage {
            input: 7_831,
            output: 610,
            cached_input: 32_080,
        })
    );
    assert_eq!(usage[1].prompt_id, "p2");
    assert_eq!(usage[1].cost_micro_usd, Some(13_470));
    assert_eq!(usage[1].tokens.as_ref().unwrap().output, 33);
    assert_eq!(usage[2].prompt_id, "p3");
    assert_eq!(usage[2].cost_micro_usd, Some(4_854));
    assert_eq!(
        usage[2].tokens,
        Some(TokenUsage {
            input: 70,
            output: 214,
            cached_input: 24_422,
        })
    );
    assert_eq!(
        windows,
        [QuotaWindow {
            name: "Weekly limit".to_owned(),
            used_percent: None,
            resets_at: Some("2026-12-21T13:00:00.000Z".to_owned()),
            state: QuotaState::Ok,
        }]
    );
}

// GIVEN a quota with an unnamed pool, model pools that repeat its meter labels and a credits balance
// WHEN the agent sends it as a quota status update
// THEN the runner sends one window per limit with a unique name, percent, reset time and state
// AND a model pool with one limit goes by the pool's name
// AND an unnamed limit beside others in its pool goes by its own id
// AND it leaves out the balance
#[tokio::test]
async fn a_standard_quota_update_becomes_named_windows() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        json!({ "jsonrpc": "2.0", "method": "quota/status_update", "params": { "pools": [
            { "poolId": "codex", "meters": [
                { "meterId": "primary", "label": "5h limit", "usedPercent": 81.6, "status": "warning",
                  "resetsAt": "2026-12-21T13:00:00.000Z" },
                { "meterId": "secondary", "label": "Weekly limit", "usedPercent": 100 }
            ]},
            { "poolId": "spark", "label": "Spark", "meters": [
                { "meterId": "primary", "label": "5h limit", "usedPercent": 3 },
                { "meterId": "secondary", "label": "Weekly limit", "resetsAt": "2026-12-21T15:00:00+02:00" }
            ]},
            { "poolId": "opus", "label": "Opus weekly", "meters": [
                { "meterId": "weekly", "label": "Weekly limit", "usedPercent": 0 }
            ]},
            { "poolId": "plan", "label": "Plan", "meters": [
                { "meterId": "hourly", "usedPercent": 99.6 },
                { "meterId": "daily", "usedPercent": 7 }
            ]},
            { "poolId": "credits", "label": "Credits", "meters": [{ "meterId": "balance", "remaining": 12 }] }
        ]}}),
        end_turn("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "one")]).await;
    let quotas: Vec<_> = played
        .outbound
        .iter()
        .filter_map(|event| match event {
            Outbound::Quota(quota) => Some(quota.windows.as_slice()),
            _ => None,
        })
        .collect();
    let window = |name: &str, used_percent, resets_at: Option<&str>, state| QuotaWindow {
        name: name.to_owned(),
        used_percent,
        resets_at: resets_at.map(str::to_owned),
        state,
    };
    assert_eq!(
        quotas,
        [[
            window(
                "5h limit",
                Some(82),
                Some("2026-12-21T13:00:00.000Z"),
                QuotaState::Warning
            ),
            window("Weekly limit", Some(100), None, QuotaState::Hit),
            window("Spark · 5h limit", Some(3), None, QuotaState::Ok),
            window(
                "Spark · Weekly limit",
                None,
                Some("2026-12-21T15:00:00+02:00"),
                QuotaState::Ok
            ),
            window("Opus weekly", Some(0), None, QuotaState::Ok),
            window("hourly", Some(100), None, QuotaState::Ok),
            window("daily", Some(7), None, QuotaState::Ok),
        ]]
    );
}

// GIVEN the agent replays a recorded Claude turn for prompt "p1"
// WHEN the runner drives the turn
// THEN the agent got initialize, a new session in "/work" with the "denrei" ACP MCP server, the "bypassPermissions" mode, then the prompt
// AND the outbound messages start with "running" and end with "idle" and the "end_turn" stop reason
// AND the two replies, the git status tool and the file write tool arrive with their final text, titles, kinds and statuses
// AND the entries first arrive in the order they began: reply, three tools, reply
#[tokio::test]
async fn a_claude_turn_streams_replies_and_tools_then_goes_idle() {
    let played = play(claude_replay(), vec![prompt("p1", "Do these in order.")]).await;

    assert_eq!(
        methods(&played),
        ["initialize", "session/new", "session/set_mode", "session/prompt"]
    );
    assert_eq!(played.requests[1]["params"]["cwd"], "/work");
    assert_eq!(
        played.requests[1]["params"]["mcpServers"],
        json!([{ "type": "acp", "name": "denrei", "serverId": "denrei" }])
    );
    assert_eq!(played.requests[2]["params"]["modeId"], "bypassPermissions");

    let states = states(&played.outbound);
    assert_eq!(states.first(), Some(&(State::Running, None, None)));
    assert_eq!(states.last(), Some(&(State::Idle, None, Some(StopReason::EndTurn))));
    assert_eq!(played.ending, Ending::TurnsClosed);

    assert_eq!(
        arrival_order(&played.outbound),
        [
            "p1:0",
            "tool:toolu_01GtMy9etb5fbBTaWQmjFfNa",
            "tool:toolu_01FGk6d4E5WsXut1CXZR16tX",
            "tool:toolu_01Aq9n5mmz8FcdE4CgXF3R1R",
            "p1:1"
        ]
    );

    let entries = latest(&played.outbound);
    assert!(reply_text(&entries, "p1:0").starts_with("\n\n> **MCP server \"denrei\" failed"));
    assert!(reply_text(&entries, "p1:1").starts_with("Step 1 failed."));

    let status = &entries["tool:toolu_01FGk6d4E5WsXut1CXZR16tX"].body["tool"];
    assert_eq!(status["title"], "git status");
    assert_eq!(status["kind"], "execute");
    assert_eq!(status["status"], "completed");

    let write = &entries["tool:toolu_01Aq9n5mmz8FcdE4CgXF3R1R"].body["tool"];
    assert_eq!(write["title"], "Write probe.txt");
    assert_eq!(write["kind"], "edit");
    assert_eq!(write["status"], "completed");
    assert_eq!(
        write["content"],
        json!([{ "type": "diff", "path": "/work/probe.txt", "old_text": null, "new_text": "hello" }])
    );
    assert_eq!(write["locations"], json!([{ "path": "/work/probe.txt", "line": null }]));
    assert_eq!(write["is_truncated"], false);
}

// GIVEN a prompt whose text is "keep", a right-to-left override, "this" and a zero-width space
// WHEN the runner sends it to the agent
// THEN the text block the agent gets reads "keepthis"
#[tokio::test]
async fn a_prompt_loses_hidden_characters_before_it_reaches_the_agent() {
    let mut script = claude_setup();
    script.extend([prompt_request("turn"), end_turn("turn")]);

    let played = play(script, vec![prompt("p1", "keep\u{202E}this\u{200B}")]).await;

    assert_eq!(played.requests[3]["params"]["prompt"][0]["text"], "keepthis");
}

// GIVEN a tool call that completes with one text output of 2,097,152 bytes
// WHEN the runner drives the turn
// THEN the tool's text is 1,048,576 bytes followed by a blank line and "Output cut at 1 MiB."
// AND the tool is marked truncated
// AND the entry body is at most 1,100,000 bytes
#[tokio::test]
async fn a_huge_tool_output_is_cut_with_a_note() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        update(json!({ "sessionUpdate": "tool_call", "toolCallId": "big", "title": "cat", "kind": "execute" })),
        update(json!({
            "sessionUpdate": "tool_call_update",
            "toolCallId": "big",
            "status": "completed",
            "content": [{ "type": "content", "content": { "type": "text", "text": "x".repeat(BIG_TOOL_BYTES) } }],
        })),
        end_turn("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let entry = &latest(&played.outbound)["tool:big"];
    let expected = format!("{}\n\n{CUT_NOTE}", "x".repeat(MAX_TOOL_TEXT_BYTES));
    assert_eq!(entry.body["tool"]["content"][0]["text"], expected);
    assert_eq!(entry.body["tool"]["is_truncated"], true);
    assert!(serde_json::to_vec(&entry.body).unwrap().len() <= MAX_BODY_BYTES);
}

// GIVEN the agent streams a reply of 1,572,864 bytes in chunks of 65,536
// WHEN the runner drives the turn
// THEN the reply is two entries: "p1:0" with 1,048,576 bytes and "p1:1" with 524,288 bytes
#[tokio::test]
async fn a_very_long_reply_is_split_into_two_entries() {
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    script.extend((0..BIG_REPLY_CHUNKS).map(|_| chunk(&"x".repeat(BIG_REPLY_CHUNK_BYTES))));
    script.push(end_turn("turn"));

    let played = play(script, vec![prompt("p1", "go")]).await;

    let entries = latest(&played.outbound);
    assert_eq!(entries.len(), 2);
    assert_eq!(reply_text(&entries, "p1:0").len(), MAX_RUN_BYTES);
    assert_eq!(
        reply_text(&entries, "p1:1").len(),
        BIG_REPLY_CHUNK_BYTES * BIG_REPLY_CHUNKS - MAX_RUN_BYTES
    );
}

// GIVEN the agent closes its pipes after the first reply chunk of a turn
// WHEN the runner drives the turn
// THEN the outbound messages end with the entry holding the chunk, then an error state with the reason "agent_crashed"
// AND the runner reports that the agent crashed
#[tokio::test]
async fn an_agent_that_dies_mid_turn_is_reported_as_crashed() {
    let mut script = claude_setup();
    script.extend([prompt_request("turn"), chunk("partial")]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(played.ending, Ending::Crashed);
    assert_eq!(
        states(&played.outbound).last(),
        Some(&(State::Error, Some(ErrorReason::AgentCrashed), None))
    );
    assert!(matches!(
        played.outbound.get(played.outbound.len() - 2),
        Some(Outbound::Entries(_))
    ));
    assert_eq!(reply_text(&latest(&played.outbound), "p1:0"), "partial");
}

// GIVEN a Codex agent that refuses a new session before and after the "api-key" sign-in
// WHEN the runner drives a prompt
// THEN the agent got initialize, a new session, authenticate with "api-key", then a second new session
// AND the only outbound message is an error state with the reason "turn_failed"
// AND the runner reports that the setup failed
#[tokio::test]
async fn an_agent_that_stays_signed_out_fails_the_turn() {
    let cwd = format!("/workspace/sessions/{SESSION}");
    let played = play_in_directory(
        fixture(CODEX, 0, 9),
        vec![prompt("p1", "go")],
        Vec::new(),
        Vec::new(),
        Path::new(&cwd),
    )
    .await;

    assert_eq!(
        methods(&played),
        ["initialize", "session/new", "authenticate", "session/new"]
    );
    assert_eq!(played.requests[2]["params"]["methodId"], "api-key");
    assert_eq!(played.requests[1]["params"]["cwd"], cwd);
    assert_eq!(played.requests[3]["params"]["cwd"], cwd);
    assert_eq!(played.ending, Ending::SetupFailed);
    assert_eq!(played.outbound.len(), 1);
    assert_eq!(
        states(&played.outbound),
        [(State::Error, Some(ErrorReason::TurnFailed), None)]
    );
}

// GIVEN a Claude agent that offers the model "sonnet", and a prompt that asks for it
// WHEN the runner drives the turn
// THEN the agent gets a config option change for "model" to "sonnet" before the prompt
#[tokio::test]
async fn a_model_the_agent_offers_is_set_before_the_prompt() {
    let mut script = claude_setup();
    script.extend(fixture(CLAUDE, 141, 142));
    script.extend([prompt_request("turn"), end_turn("turn")]);
    let asking = Prompt {
        model: Some("sonnet".to_owned()),
        ..prompt("p1", "go")
    };

    let played = play(script, vec![asking]).await;

    assert_eq!(
        methods(&played),
        [
            "initialize",
            "session/new",
            "session/set_mode",
            "session/set_config_option",
            "session/prompt"
        ]
    );
    assert_eq!(played.requests[3]["params"]["configId"], "model");
    assert_eq!(played.requests[3]["params"]["value"], "sonnet");
}

// GIVEN a model change that leaves only the effort "Default"
// WHEN a prompt asks for that model and the effort "high"
// THEN the prompt is sent without an effort change
// AND the last options report of the session has no efforts
#[tokio::test]
async fn an_effort_the_model_does_not_offer_does_not_fail_the_turn() {
    let mut script = claude_setup();
    let mut change = fixture(CLAUDE, 141, 142);
    change[1]["result"]["configOptions"][1]["currentValue"] = json!("default");
    change[1]["result"]["configOptions"][1]["options"] = json!([{"value":"default", "name":"Default"}]);
    script.extend(change);
    script.extend([prompt_request("turn"), end_turn("turn")]);
    let asking = Prompt {
        model: Some("sonnet".to_owned()),
        effort: Some("high".to_owned()),
        ..prompt("p1", "go")
    };

    let played = play(script, vec![asking]).await;

    assert_eq!(
        methods(&played),
        [
            "initialize",
            "session/new",
            "session/set_mode",
            "session/set_config_option",
            "session/prompt"
        ]
    );
    let latest = played.outbound.iter().rev().find_map(|message| match message {
        Outbound::Options(options) if options.session_id.is_some() => Some(options),
        _ => None,
    });
    assert!(latest.is_some_and(|options| options.efforts.is_empty()));
}

// GIVEN switching from Opus to Haiku changes the current effort from high to medium
// WHEN one turn uses both overrides and the next uses the defaults
// THEN the menus contain only the named choices and Claude restores Opus and high
#[tokio::test]
async fn claude_choices_are_reported_and_both_defaults_can_be_restored() {
    let mut script = claude_setup();
    script[5]["result"]["configOptions"][0]["currentValue"] = json!("opus");
    script[5]["result"]["configOptions"][1]["currentValue"] = json!("high");
    script[8]["params"]["update"]["configOptions"][0]["currentValue"] = json!("opus");
    script[8]["params"]["update"]["configOptions"][1]["currentValue"] = json!("high");
    for (id, model, effort) in [
        ("model", "haiku", "medium"),
        ("effort", "haiku", "low"),
        ("switch", "sonnet", "low"),
        ("unpin", "sonnet", "default"),
        ("reset-model", "opus", "medium"),
        ("reset-effort", "opus", "high"),
    ] {
        let mut options = script[5]["result"]["configOptions"].clone();
        options[0]["currentValue"] = json!(model);
        options[1]["currentValue"] = json!(effort);
        script.push(json!({"id":id, "method":"session/set_config_option"}));
        script.push(json!({"jsonrpc":"2.0", "id":id, "result":{"configOptions":options}}));
        if id == "effort" {
            script.extend([prompt_request("first"), end_turn("first")]);
        } else if id == "unpin" {
            script.extend([prompt_request("switch-only"), end_turn("switch-only")]);
        }
    }
    script.extend([prompt_request("second"), end_turn("second")]);

    let first = Prompt {
        model: Some("haiku".into()),
        effort: Some("low".into()),
        ..prompt("p1", "first")
    };
    let switch = Prompt {
        model: Some("sonnet".into()),
        ..prompt("ps", "switch-only")
    };
    let played = play(script, vec![first, switch, prompt("p2", "second")]).await;
    let Some(Outbound::Options(choices)) = played.outbound.first() else {
        panic!("missing choices");
    };
    assert_eq!(
        choices
            .models
            .iter()
            .map(|choice| choice.id.as_str())
            .collect::<Vec<_>>(),
        ["sonnet", "fable", "opus", "haiku"]
    );
    assert_eq!(
        choices
            .efforts
            .iter()
            .map(|choice| choice.id.as_str())
            .collect::<Vec<_>>(),
        ["low", "medium", "high", "xhigh", "max"]
    );
    let selected = played
        .requests
        .iter()
        .filter(|request| request["method"] == "session/set_config_option")
        .map(|request| &request["params"]["value"])
        .collect::<Vec<_>>();
    assert_eq!(selected, ["haiku", "low", "sonnet", "default", "opus", "high"]);
}

// GIVEN a live agent that refuses a model change and does not offer a second model
// WHEN the runner receives both prompts
// THEN both turns fail without sending either prompt under the wrong model
#[tokio::test]
async fn unavailable_or_refused_options_fail_the_turn_before_prompting() {
    let mut script = claude_setup();
    script.extend([
        json!({"id":"model", "method":"session/set_config_option"}),
        json!({"jsonrpc":"2.0", "id":"model", "error":{"code":-32602, "message":"refused"}}),
        wait(SETTLE_MS),
    ]);
    let prompts = ["sonnet", "unavailable"].map(|model| Prompt {
        model: Some(model.into()),
        ..prompt(model, "go")
    });

    let played = play(script, Vec::from(prompts)).await;

    assert_eq!(
        states(&played.outbound),
        [(State::Error, Some(ErrorReason::TurnFailed), None); 2]
    );
    assert!(!methods(&played).contains(&"session/prompt"));
}

// GIVEN the agent answers the first prompt with a JSON-RPC error and the second with a short reply
// WHEN the runner drives both prompts on one connection
// THEN the first turn ends with an error state with the reason "turn_failed"
// AND the second turn runs normally and ends idle with the reply "p2:0"
#[tokio::test]
async fn the_next_prompt_runs_after_a_turn_fails() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("first"),
        json!({ "jsonrpc": "2.0", "id": "first", "error": { "code": -32603, "message": "boom" } }),
        prompt_request("second"),
        chunk("hi"),
        end_turn("second"),
    ]);

    let played = play(script, vec![prompt("p1", "one"), prompt("p2", "two")]).await;

    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Error, Some(ErrorReason::TurnFailed), None),
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::EndTurn)),
        ]
    );
    assert_eq!(reply_text(&latest(&played.outbound), "p2:0"), "hi");
    assert_eq!(played.ending, Ending::TurnsClosed);
}

// GIVEN the agent flips between reply and thought chunks 1,500 times in one turn
// WHEN the runner drives the turn
// THEN the turn sends 1,000 entries and drops the rest
// AND no message carries more than 100 entries
#[tokio::test(start_paused = true)]
async fn a_turn_stops_creating_entries_past_the_cap() {
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    script.extend((0..FLIPS_PAST_THE_CAP).map(|number| if number % 2 == 0 { chunk("a") } else { thought("b") }));
    script.push(end_turn("turn"));

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(latest(&played.outbound).len(), MAX_TURN_ENTRIES);
    assert!(
        sent_entries(&played.outbound)
            .iter()
            .all(|batch| batch.len() <= MAX_ENTRIES)
    );
    assert_eq!(played.ending, Ending::TurnsClosed);
}

// GIVEN the agent streams 36 MiB of reply text in one turn
// WHEN the runner drives the turn
// THEN the turn keeps 33,554,432 bytes of text and drops the rest
// AND the turn still ends
#[tokio::test(start_paused = true)]
async fn a_turn_stops_keeping_text_past_the_byte_budget() {
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    script.extend((0..BIG_CHUNKS).map(|_| chunk(&"x".repeat(BIG_CHUNK_BYTES))));
    script.push(end_turn("turn"));

    let played = play(script, vec![prompt("p1", "go")]).await;

    let kept: usize = latest(&played.outbound)
        .values()
        .map(|entry| entry.body["text"].as_str().unwrap().len())
        .sum();
    assert_eq!(kept, MAX_TURN_BYTES);
    assert_eq!(played.ending, Ending::TurnsClosed);
}

fn steer(prompt_id: &str, text: &str) -> Steer {
    Steer {
        request_id: json!(7),
        prompt: prompt(prompt_id, text),
    }
}

fn release(index: usize) -> Value {
    json!({ "release_steer": index })
}

fn steering_request() -> Value {
    fixture(CLAUDE_STEER, 19, 19).remove(0)
}

fn steer_chunk(text: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "method": "session/update",
        "params": {
            "sessionId": STEER_AGENT_SESSION,
            "update": { "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": text } },
        },
    })
}

fn steered(outbound: &[Outbound]) -> Vec<(&str, SteerOutcome)> {
    outbound
        .iter()
        .filter_map(|message| match message {
            Outbound::Steered { reply, .. } => Some((reply.prompt_id.as_str(), reply.outcome)),
            _ => None,
        })
        .collect()
}

fn steered_at(outbound: &[Outbound]) -> Vec<usize> {
    (0..outbound.len())
        .filter(|&at| matches!(outbound[at], Outbound::Steered { .. }))
        .collect()
}

fn batches_with(outbound: &[Outbound], entry_id: &str) -> Vec<usize> {
    (0..outbound.len())
        .filter(|&at| match &outbound[at] {
            Outbound::Entries(entries) => entries.entries.iter().any(|entry| entry.entry_id == entry_id),
            _ => false,
        })
        .collect()
}

fn steering_params(text: &str) -> Value {
    json!({
        "sessionId": STEER_AGENT_SESSION,
        "prompt": [{ "type": "text", "text": text }],
        "_meta": { "steering": { "idleBehavior": "promptRequired" } },
    })
}

// GIVEN the Claude steer recording where prompt "p1" runs a tool and steer "s1" with text "Stop and say done" is released
// WHEN the agent answers injected, streams "Before the next tool.", then starts a second tool
// THEN the agent got "_session/steering" with the session, that text and the "promptRequired" idle behavior
// AND the steer is reported once as injected, after every message that holds the reply and before the one that first holds the second tool
// AND the reply stays in one entry
#[tokio::test(start_paused = true)]
async fn an_injected_steer_is_reported_at_the_next_tool() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.push(wait(SETTLE_MS));
    script.extend(fixture(CLAUDE_STEER, 21, 23));
    script.extend([steer_chunk("Before the "), steer_chunk("next tool.")]);
    script.extend(fixture(CLAUDE_STEER, 24, 46));

    let steers = vec![steer("s1", "Stop and say done")];
    let played = play_steered(script, vec![prompt("p1", "go")], steers).await;

    assert_eq!(played.requests[4]["method"], "_session/steering");
    assert_eq!(played.requests[4]["params"], steering_params("Stop and say done"));
    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Injected)]);
    let reported = steered_at(&played.outbound)[0];
    let reply_batches = batches_with(&played.outbound, "p1:0");
    assert!(!reply_batches.is_empty() && reply_batches.iter().all(|&at| at < reported));
    assert!(batches_with(&played.outbound, SECOND_TOOL)[0] > reported);
    assert_eq!(reply_text(&latest(&played.outbound), "p1:0"), "Before the next tool.");
}

// GIVEN steer "s1" was injected and reported at the next tool
// WHEN the same steer "s1" is released again
// THEN the agent got no second "_session/steering"
// AND the steer is reported as injected a second time
#[tokio::test(start_paused = true)]
async fn the_same_steer_twice_reaches_the_agent_once() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.push(wait(SETTLE_MS));
    script.extend(fixture(CLAUDE_STEER, 24, 24));
    script.extend([release(1), wait(SETTLE_MS)]);
    script.extend(fixture(CLAUDE_STEER, 46, 46));
    script.push(wait(SETTLE_MS));

    let steers = vec![steer("s1", "Stop"), steer("s1", "Stop")];
    let played = play_steered(script, vec![prompt("p1", "go")], steers).await;

    let steerings = methods(&played)
        .iter()
        .filter(|method| **method == "_session/steering")
        .count();
    assert_eq!(steerings, 1);
    assert_eq!(
        steered(&played.outbound),
        [("s1", SteerOutcome::Injected), ("s1", SteerOutcome::Injected)]
    );
}

// GIVEN steer "s1" was injected during prompt "p1"
// WHEN prompt "s1" then arrives on the turn channel
// THEN no "session/prompt" reaches the agent for it
// AND the session runs one turn
#[tokio::test(start_paused = true)]
async fn an_injected_prompt_does_not_run_again_as_a_prompt() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.extend(fixture(CLAUDE_STEER, 46, 46));
    script.push(wait(SETTLE_MS));

    let prompts = vec![prompt("p1", "go"), prompt("s1", "Stop")];
    let played = play_steered(script, prompts, vec![steer("s1", "Stop")]).await;

    assert_eq!(
        methods(&played),
        [
            "initialize",
            "session/new",
            "session/set_mode",
            "session/prompt",
            "_session/steering"
        ]
    );
    assert_eq!(played.ending, Ending::TurnsClosed);
    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::EndTurn)),
            (State::Idle, None, Some(StopReason::EndTurn))
        ]
    );
}

// GIVEN the agent never answers "_session/steering" and keeps its pipes open for 20 seconds
// WHEN the turn ends
// THEN exactly 10 seconds after the turn started the steer is reported as refused, and the session goes idle
#[tokio::test(start_paused = true)]
async fn a_steer_the_agent_never_answers_is_refused_after_the_turn_ends() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.extend([release(0), steering_request()]);
    script.extend(fixture(CLAUDE_STEER, 46, 46));
    script.push(wait(2 * STEER_WAIT_SECONDS * 1000));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Refused)]);
    let reported = steered_at(&played.outbound)[0];
    assert_eq!(
        played.times[reported] - played.times[0],
        Duration::from_secs(STEER_WAIT_SECONDS)
    );
    assert!(matches!(played.outbound.last(), Some(Outbound::State(state)) if state.state == State::Idle));
    assert_eq!(played.ending, Ending::TurnsClosed);
}

// GIVEN the agent answers "_session/steering" with a JSON-RPC error
// WHEN the runner maps it
// THEN the steer is reported as refused
// AND the turn still ends idle with "end_turn"
#[tokio::test]
async fn an_error_answer_refuses_the_steer_and_the_turn_ends() {
    let error = json!({
        "jsonrpc": "2.0",
        "id": steering_request()["id"],
        "error": { "code": -32603, "message": "boom" },
    });
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.extend([release(0), steering_request(), error]);
    script.extend(fixture(CLAUDE_STEER, 46, 46));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Refused)]);
    assert_eq!(
        states(&played.outbound).last(),
        Some(&(State::Idle, None, Some(StopReason::EndTurn)))
    );
}

// GIVEN a runner whose session has no running turn
// WHEN a steer arrives
// THEN the steer is reported as refused with the steer's request id
// AND the agent is never started
#[tokio::test]
async fn a_steer_with_no_running_turn_is_refused() {
    let (drive_end, _agent_end) = tokio::io::duplex(PIPE_BYTES);
    let (reader, writer) = tokio::io::split(drive_end);
    let (turn_sender, mut turns) = mpsc::unbounded_channel();
    let (steer_sender, mut steers) = mpsc::unbounded_channel();
    let (_stop_sender, mut stops) = mpsc::unbounded_channel();
    let (outbound_sender, mut outbound_receiver) = mpsc::channel(OUTBOUND_CAPACITY);
    steer_sender.send(steer("s1", "Stop")).unwrap();

    let offline = forwarder(OFFLINE_URL, PathBuf::new());
    let driving = drive(
        reader,
        writer,
        SESSION,
        Path::new("/work"),
        Channels {
            turns: &mut turns,
            steers: &mut steers,
            stops: &mut stops,
            outbound: &outbound_sender,
            forwarder: &offline,
        },
    );
    let answering = async {
        let answer = outbound_receiver.recv().await;
        drop(turn_sender);
        answer
    };
    let (ending, answer) = timeout(LIMIT, async { tokio::join!(driving, answering) })
        .await
        .unwrap();

    assert_eq!(ending, Ending::TurnsClosed);
    let Some(Outbound::Steered { request_id, reply }) = answer else {
        panic!("a steer report expected");
    };
    assert_eq!(request_id, json!(7));
    assert_eq!((reply.prompt_id.as_str(), reply.outcome), ("s1", SteerOutcome::Refused));
}

// GIVEN a turn that streams "partial" and a stop that arrives while it runs
// WHEN the agent answers the prompt with the stop reason "cancelled"
// THEN the agent gets "session/cancel" with its own session id
// AND the session reports running, then idle with the stop reason "cancelled"
// AND the reply "partial" is sent
#[tokio::test(start_paused = true)]
async fn a_stop_cancels_the_agent_and_the_turn_goes_idle_as_cancelled() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        chunk("partial"),
        wait(SETTLE_MS),
        stop(),
        expect_cancel(),
        cancelled("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let cancel = played.requests.last().unwrap();
    assert_eq!(cancel["method"], "session/cancel");
    assert_eq!(cancel["params"]["sessionId"], AGENT_SESSION);
    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::Cancelled))
        ]
    );
    assert_eq!(reply_text(&latest(&played.outbound), "p1:0"), "partial");
    assert_eq!(played.ending, Ending::TurnsClosed);
}

// GIVEN a stop and then a prompt "p2" that both arrive after the agent finished its first turn
// WHEN the session waits for the next prompt
// THEN the stop is dropped and the agent gets no "session/cancel"
// AND the second turn runs and ends idle with the reply "two"
#[tokio::test(start_paused = true)]
async fn a_stop_between_turns_is_dropped_and_the_next_prompt_runs() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("first"),
        chunk("one"),
        end_turn("first"),
        wait(SETTLE_MS),
        stop(),
        wait(SETTLE_MS),
        json!({ "release_prompt": 0 }),
        prompt_request("second"),
        chunk("two"),
        end_turn("second"),
    ]);

    let played = play_fed(script, vec![prompt("p1", "one")], Vec::new(), vec![prompt("p2", "two")]).await;

    assert!(!methods(&played).contains(&"session/cancel"));
    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::EndTurn)),
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::EndTurn)),
        ]
    );
    assert_eq!(reply_text(&latest(&played.outbound), "p2:0"), "two");
}

// GIVEN the agent never answers the prompt after "session/cancel" and keeps its pipes open for 40 seconds
// WHEN 35 seconds pass after the stop
// THEN the session ends as abandoned, with the reply "partial" sent in its last batch
// AND the session reports running and nothing after it, so no crash is reported
#[tokio::test(start_paused = true)]
async fn an_agent_that_ignores_the_cancel_is_abandoned_after_35_seconds() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        chunk("partial"),
        stop(),
        expect_cancel(),
        wait(IGNORED_CANCEL_PIPES_MS),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(played.ending, Ending::Abandoned);
    assert_eq!(states(&played.outbound), [(State::Running, None, None)]);
    assert_eq!(reply_text(&latest(&played.outbound), "p1:0"), "partial");
    assert_eq!(
        played.ended_at - played.times[0],
        Duration::from_secs(STOP_WAIT_SECONDS)
    );
}

fn forwarder(url: &str, credentials: PathBuf) -> Forwarder {
    install_crypto_provider();
    let account = Account {
        url: Url::parse(url).unwrap(),
        name: "agent".to_owned(),
        credentials,
    };

    Forwarder::new(Arc::new(account), mpsc::channel(1).0, plain_client)
}

fn plain_client(_url: &str, _allow_private_urls: bool) -> Option<Client> {
    Some(Client::new())
}

async fn signed_in_forwarder(url: &str, scratch: &Scratch) -> Forwarder {
    let credentials = scratch.root.join("runners.json");
    let credential = Credential {
        access_token: "dr_at_old".to_owned(),
        refresh_token: "dr_rt_old".to_owned(),
        expires_at: FAR_FUTURE_SECONDS,
    };
    oauth::store(
        &credentials,
        &credential_key(&Url::parse(url).unwrap(), "agent"),
        credential,
    )
    .await
    .unwrap();

    forwarder(url, credentials)
}

async fn mcp_call(forwarder: &Forwarder, server_id: &str, method: &str, params: Value) -> Played {
    let call = json!({
        "jsonrpc": "2.0",
        "id": "m1",
        "method": "mcp/message",
        "params": { "serverId": server_id, "requestId": "r1", "method": method, "params": params },
    });
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        json!({ "agent_request": call }),
        end_turn("turn"),
    ]);

    play_forwarded(
        forwarder,
        script,
        vec![prompt("p1", "go")],
        Vec::new(),
        Vec::new(),
        Path::new("/work"),
    )
    .await
}

// GIVEN a Claude agent that takes MCP over ACP and a Denrei whose tool list holds U+202E and U+200B
// WHEN the agent sends "mcp/message" for "tools/list" to the server "denrei"
// THEN the new session declared the ACP server "denrei"
// AND the agent gets Denrei's tool list with neither hidden character in it
// AND Denrei got the runner's own token and the MCP method
#[tokio::test]
async fn the_agent_lists_denrei_tools_over_acp() {
    let scratch = Scratch::new("mcp-list");
    let tools = json!({ "tools": [{ "name": "issue_get", "description": "A\u{202E}B\u{200B}C" }] });
    let mut fake = fake_http(vec![(200, json!({ "jsonrpc": "2.0", "id": 1, "result": tools }))]).await;
    let forwarder = signed_in_forwarder(&fake.url, &scratch).await;

    let played = mcp_call(&forwarder, "denrei", "tools/list", json!({})).await;

    assert_eq!(
        played.requests[1]["params"]["mcpServers"],
        json!([{ "type": "acp", "name": "denrei", "serverId": "denrei" }])
    );
    assert_eq!(
        played.requests[4]["result"],
        json!({ "result": { "tools": [{ "name": "issue_get", "description": "ABC" }] } })
    );
    let request = fake.requests.recv().await.unwrap().to_ascii_lowercase();
    assert!(request.starts_with("post /mcp "));
    assert!(request.contains("authorization: bearer dr_at_old"));
    assert!(request.contains("mcp-method: tools/list"));
}

// GIVEN a Claude agent on a session
// WHEN the agent sends "mcp/message" for the undeclared server "other", or "tools/call" with params over 1 MiB
// THEN the agent gets error -33001, or the MCP error -32602
// AND nothing is sent to Denrei
#[tokio::test]
async fn refused_mcp_messages_are_not_forwarded() {
    let params = json!({ "name": "comment_create", "arguments": { "body": "x".repeat(OVER_MCP_PARAMS_BYTES) } });

    for (server_id, method, params, code_path, code) in [
        ("other", "tools/list", json!({}), "/error/code", -33001),
        ("denrei", "tools/call", params, "/result/error/code", -32602),
    ] {
        let scratch = Scratch::new("mcp-refused");
        let mut fake = fake_http(Vec::new()).await;
        let forwarder = signed_in_forwarder(&fake.url, &scratch).await;

        let played = mcp_call(&forwarder, server_id, method, params).await;

        assert_eq!(played.requests[4].pointer(code_path), Some(&json!(code)));
        assert!(fake.requests.try_recv().is_err());
    }
}

// GIVEN a stored token that Denrei rejects with 401, and a token endpoint that issues "dr_at_new"
// WHEN the agent sends "mcp/message" for "tools/call"
// THEN the runner refreshes the token and sends the call again once, with the new token
// AND the agent gets the result
#[tokio::test]
async fn a_401_refreshes_the_token_and_retries_once() {
    let scratch = Scratch::new("mcp-refresh");
    let mut fake = fake_http(vec![
        (401, json!({ "error": "invalid_token" })),
        (
            200,
            json!({ "access_token": "dr_at_new", "refresh_token": "dr_rt_new", "expires_in": 3600 }),
        ),
        (200, json!({ "jsonrpc": "2.0", "id": 1, "result": { "content": [] } })),
    ])
    .await;
    let forwarder = signed_in_forwarder(&fake.url, &scratch).await;

    let played = mcp_call(&forwarder, "denrei", "tools/call", json!({ "name": "issue_get" })).await;

    assert_eq!(played.requests[4]["result"], json!({ "result": { "content": [] } }));
    let mut requests = Vec::new();
    while let Ok(request) = fake.requests.try_recv() {
        requests.push(request);
    }
    assert!(requests[0].contains("Bearer dr_at_old"));
    assert!(requests[1].starts_with("POST /oauth/token "));
    assert!(requests[2].contains("Bearer dr_at_new"));
}

const PROJECT_A: &str = "0192f0a0-aaaa-7000-8000-00000000000a";
const PROJECT_B: &str = "0192f0a0-bbbb-7000-8000-00000000000b";
const SECRET_HEADER: &str = "Bearer upstream-secret";

async fn fake_upstream(is_unauthorized: bool) -> FakeHttp {
    let tools = json!([
        { "name": "read", "inputSchema": { "type": "object" } },
        { "name": "write", "inputSchema": { "type": "object" } },
        { "name": "bad name\u{202E}", "inputSchema": { "type": "object" } },
    ]);

    fake_mcp(tools, is_unauthorized).await
}

fn received(upstream: &mut FakeHttp, method: &str) -> Vec<String> {
    let mut found = Vec::new();
    while let Ok(request) = upstream.requests.try_recv() {
        if request.contains(&format!("\"method\":\"{method}\"")) {
            found.push(request);
        }
    }

    found
}

fn upstream_server(url: &str, project_ids: Option<&[&str]>, tools: Option<&[&str]>) -> McpServerConfig {
    McpServerConfig {
        handle: "github".to_owned(),
        url: url.to_owned(),
        headers: BTreeMap::from([("Authorization".to_owned(), SECRET_HEADER.to_owned())]),
        project_ids: project_ids.map(|ids| ids.iter().map(|id| (*id).to_owned()).collect()),
        tools: tools.map(|names| names.iter().map(|name| (*name).to_owned()).collect()),
    }
}

fn snapshot(revision: i64, servers: Vec<McpServerConfig>) -> McpConfig {
    McpConfig {
        revision,
        allow_private_urls: true,
        servers,
    }
}

fn upstream_forwarder() -> (Forwarder, mpsc::Receiver<Outbound>) {
    install_crypto_provider();
    let account = Account {
        url: Url::parse(OFFLINE_URL).unwrap(),
        name: "agent".to_owned(),
        credentials: PathBuf::new(),
    };
    let (outbound, statuses) = mpsc::channel(8);

    (Forwarder::new(Arc::new(account), outbound, plain_client), statuses)
}

fn session(forwarder: &Forwarder) -> Declared {
    forwarder.declare(Some(PROJECT_A.to_owned()))
}

async fn call_tool(forwarder: &Forwarder, session: &Declared, tool: &str) -> Value {
    let reply = forwarder
        .forward(
            Some(session),
            "github",
            "tools/call",
            json!({ "name": tool }).as_object().cloned(),
        )
        .await;

    serde_json::to_value(reply.map_err(|error| error.code)).unwrap()
}

// GIVEN a snapshot with servers for project A, project B and all projects, one of them limited to the tool "read"
// WHEN a session in project A starts and the agent lists the tools of each
// THEN the session declares "denrei" and the servers for A and for all, by handle only
// AND no header value reaches the agent
// AND the agent sees only the allowed tool of the limited server
// AND a server of project B is not declared and answers -33001
#[tokio::test]
async fn a_session_gets_the_servers_of_its_project() {
    let mut upstream = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    let mut elsewhere = upstream_server(&upstream.url, Some(&[PROJECT_B]), None);
    elsewhere.handle = "gitlab".to_owned();
    let mut everywhere = upstream_server(&upstream.url, None, None);
    everywhere.handle = "docs".to_owned();
    forwarder.update_config(snapshot(
        1,
        vec![
            upstream_server(&upstream.url, Some(&[PROJECT_A]), Some(&["read"])),
            elsewhere,
            everywhere,
        ],
    ));
    let list = |server_id: &str| {
        json!({
            "agent_request": {
                "jsonrpc": "2.0",
                "id": server_id,
                "method": "mcp/message",
                "params": { "serverId": server_id, "requestId": "r1", "method": "tools/list", "params": {} },
            }
        })
    };
    let mut script = claude_setup();
    script.extend([prompt_request("turn"), list("github"), list("gitlab"), end_turn("turn")]);
    let mut in_project_a = prompt("p1", "go");
    in_project_a.project_id = Some(PROJECT_A.to_owned());

    let played = play_forwarded(
        &forwarder,
        script,
        vec![in_project_a],
        Vec::new(),
        Vec::new(),
        Path::new("/work"),
    )
    .await;

    assert_eq!(
        played.requests[1]["params"]["mcpServers"],
        json!([
            { "type": "acp", "name": "denrei", "serverId": "denrei" },
            { "type": "acp", "name": "github", "serverId": "github" },
            { "type": "acp", "name": "docs", "serverId": "docs" },
        ])
    );
    assert!(!played.requests[1].to_string().contains("upstream-secret"));
    let tools = &played.requests[4]["result"]["result"]["tools"];
    assert_eq!(tools.as_array().unwrap().len(), 1);
    assert_eq!(tools[0]["name"], "read");
    assert_eq!(played.requests[5]["error"]["code"], -33001);
    let listing = received(&mut upstream, "tools/list").remove(0).to_ascii_lowercase();
    assert!(listing.contains("authorization: bearer upstream-secret"));
}

// GIVEN a server on automatic tools whose upstream lists a tool with a name the MCP rule refuses
// WHEN a session lists the tools and calls that tool
// THEN the list holds only the valid names and the call is refused without reaching the upstream
#[tokio::test]
async fn automatic_mode_skips_tools_with_invalid_names() {
    let mut upstream = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&upstream.url, None, None)]));
    let session = session(&forwarder);

    let list = forwarder
        .forward(Some(&session), "github", "tools/list", None)
        .await
        .unwrap();
    let call = call_tool(&forwarder, &session, "bad name\u{202E}").await;

    let names: Vec<_> = serde_json::to_value(list).unwrap()["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].clone())
        .collect();
    assert_eq!(names, [json!("read"), json!("write")]);
    assert_eq!(call["Ok"]["error"]["message"], "This tool was turned off in Denrei.");
    assert!(received(&mut upstream, "tools/call").is_empty());
}

// GIVEN a server whose headers change in a new snapshot, as an OAuth token refresh does
// WHEN the agent calls a tool again
// THEN the upstream gets a new connection with the new header, and the session keeps its grant
#[tokio::test]
async fn changed_headers_rebuild_the_client() {
    let mut upstream = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&upstream.url, None, None)]));
    let session = session(&forwarder);
    call_tool(&forwarder, &session, "read").await;
    let mut changed = upstream_server(&upstream.url, None, None);
    changed
        .headers
        .insert("Authorization".to_owned(), "Bearer rotated".to_owned());
    forwarder.update_config(snapshot(2, vec![changed]));

    call_tool(&forwarder, &session, "read").await;

    let calls = received(&mut upstream, "tools/call");
    assert!(calls[0].to_ascii_lowercase().contains("bearer upstream-secret"));
    assert!(calls[1].to_ascii_lowercase().contains("bearer rotated"));
}

// GIVEN an upstream that answers 401
// WHEN the agent calls a tool
// THEN the runner sends mcp/status auth_failed with the snapshot revision
// GIVEN an upstream nobody listens on
// WHEN the agent calls a tool
// THEN the runner sends mcp/status unreachable
#[tokio::test]
async fn upstream_failures_are_reported_to_denrei() {
    let upstream = fake_upstream(true).await;
    let (forwarder, mut statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(7, vec![upstream_server(&upstream.url, None, None)]));

    let first_session = session(&forwarder);
    let (refused, status) = tokio::join!(call_tool(&forwarder, &first_session, "read"), async {
        let status = statuses.recv().await;
        forwarder.update_config(snapshot(8, vec![upstream_server("http://127.0.0.1:9/mcp", None, None)]));

        status
    });

    assert!(refused["Err"].is_number());
    let Some(Outbound::McpStatus(status)) = status else {
        panic!("no status");
    };
    assert_eq!(
        (status.handle.as_str(), status.kind, status.revision),
        ("github", McpStatusKind::AuthFailed, 7)
    );

    call_tool(&forwarder, &session(&forwarder), "read").await;
    let Some(Outbound::McpStatus(status)) = statuses.recv().await else {
        panic!("no status");
    };
    assert_eq!((status.kind, status.revision), (McpStatusKind::Unreachable, 8));
}

// GIVEN an upstream that answers 401 until it sees the header "Bearer rotated"
// WHEN the agent calls a tool and Denrei pushes a snapshot with that header after the 401
// THEN the runner sends mcp/status auth_failed once
// AND the call is sent again with the new header and succeeds
#[tokio::test]
async fn a_call_refused_with_401_is_retried_with_the_refreshed_headers() {
    let mut upstream = fake_upstream(true).await;
    let (forwarder, mut statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&upstream.url, None, None)]));
    let mut rotated = upstream_server(&upstream.url, None, None);
    rotated
        .headers
        .insert("Authorization".to_owned(), "Bearer rotated".to_owned());

    let session = session(&forwarder);
    let (reply, ()) = tokio::join!(call_tool(&forwarder, &session, "read"), async {
        statuses.recv().await;
        forwarder.update_config(snapshot(2, vec![rotated]));
    });

    assert!(reply["Ok"]["result"]["content"].is_array());
    assert!(statuses.try_recv().is_err());
    assert!(
        received(&mut upstream, "tools/call")[0]
            .to_ascii_lowercase()
            .contains("bearer rotated")
    );
}

// GIVEN a session that started with only "read" allowed, and one with every tool allowed
// WHEN a snapshot allows every tool, then one turns "write" off, then one allows every tool again
// THEN "write" is refused for both sessions, as it never grew back, and never reaches the upstream
// AND "read" still works for the narrow one
// AND a snapshot without the server ends the session's use of it at once
#[tokio::test]
async fn every_snapshot_narrows_the_grants_of_a_running_session() {
    let mut upstream = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&upstream.url, None, Some(&["read"]))]));
    let narrow = session(&forwarder);
    forwarder.update_config(snapshot(2, vec![upstream_server(&upstream.url, None, None)]));
    let wide = session(&forwarder);
    forwarder.update_config(snapshot(3, vec![upstream_server(&upstream.url, None, Some(&["read"]))]));
    forwarder.update_config(snapshot(4, vec![upstream_server(&upstream.url, None, None)]));

    let gained = call_tool(&forwarder, &narrow, "write").await;
    let read = call_tool(&forwarder, &narrow, "read").await;
    let regained = call_tool(&forwarder, &wide, "write").await;

    assert_eq!(gained["Ok"]["error"]["message"], "This tool was turned off in Denrei.");
    assert_eq!(read["Ok"]["result"]["content"][0]["text"], "AB");
    assert_eq!(
        regained["Ok"]["error"]["message"],
        "This tool was turned off in Denrei."
    );
    assert_eq!(received(&mut upstream, "tools/call").len(), 1);

    forwarder.update_config(snapshot(5, Vec::new()));
    let listed = forwarder.forward(Some(&narrow), "github", "tools/list", None).await;

    assert!(listed.is_err());
}

// GIVEN a session on the server "github"
// WHEN the agent opens it with "server/discover", as Codex does
// THEN the runner answers the tools capability itself, without calling the upstream
#[tokio::test]
async fn an_external_server_answers_discover_locally() {
    let mut upstream = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&upstream.url, None, None)]));
    let session = session(&forwarder);

    let reply = forwarder
        .forward(
            Some(&session),
            "github",
            "server/discover",
            json!({}).as_object().cloned(),
        )
        .await;

    let reply = serde_json::to_value(reply.map_err(|error| error.code)).unwrap();
    assert_eq!(reply["Ok"]["result"]["capabilities"], json!({ "tools": {} }));
    assert!(upstream.requests.try_recv().is_err());
}

// GIVEN a running session on the server "github"
// WHEN a later snapshot gives the handle "github" to a server at another URL
// THEN the session's calls and lists are refused and nothing reaches the new URL
#[tokio::test]
async fn a_handle_reused_for_another_server_is_not_granted_to_a_running_session() {
    let old = fake_upstream(false).await;
    let mut new = fake_upstream(false).await;
    let (forwarder, _statuses) = upstream_forwarder();
    forwarder.update_config(snapshot(1, vec![upstream_server(&old.url, None, None)]));
    let session = session(&forwarder);
    forwarder.update_config(snapshot(2, vec![upstream_server(&new.url, None, None)]));

    let call = call_tool(&forwarder, &session, "read").await;
    let list = forwarder.forward(Some(&session), "github", "tools/list", None).await;

    assert_eq!(call["Ok"]["error"]["message"], "This tool was turned off in Denrei.");
    assert!(list.is_err());
    assert!(new.requests.try_recv().is_err());
}
