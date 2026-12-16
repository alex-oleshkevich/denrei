#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use denrei_client::protocol::MAX_ENTRIES;
use denrei_client::protocol::{Entry, EntryKind, ErrorReason, MAX_BODY_BYTES, Prompt, State, SteerOutcome, StopReason};
use denrei_runner::acp::{
    CUT_NOTE, Ending, MAX_RUN_BYTES, MAX_TOOL_ITEMS, MAX_TOOL_TEXT_BYTES, MAX_TURN_BYTES, MAX_TURN_ENTRIES, Outbound,
    Steer, drive,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream};
use tokio::sync::mpsc;
use tokio::task::yield_now;
use tokio::time::{Instant, sleep, timeout};

const SESSION: &str = "0192f0a0-1111-7000-8000-000000000001";
const AGENT_SESSION: &str = "9a29a1cf-9d60-48a1-9dec-7da925eb7af1";
const CLAUDE: &str = include_str!("fixtures/claude.jsonl");
const CODEX: &str = include_str!("fixtures/codex.jsonl");
const CLAUDE_STEER: &str = include_str!("fixtures/claude-steer.jsonl");
const CODEX_STEER_FROM_SOURCE: &str = include_str!("fixtures/codex-steer-from-source.jsonl");
const STEER_AGENT_SESSION: &str = "5f66edee-5a5e-471a-ae8c-7c9b43416725";
const CODEX_AGENT_SESSION: &str = "019a0000-0000-7000-8000-00000000c0de";
const SECOND_TOOL: &str = "tool:toolu_018L54Mkuq88mqbE65bnvzV1";
const SETTLE_MS: u64 = 50;
const STEER_WAIT_SECONDS: u64 = 10;
const STOP_WAIT_SECONDS: u64 = 35;
const IGNORED_CANCEL_PIPES_MS: u64 = 40_000;
const OPEN_PIPES_MS: u64 = 2 * STEER_WAIT_SECONDS * 1000;
const PIPE_BYTES: usize = 8 * 1024 * 1024;
const OUTBOUND_CAPACITY: usize = 1024;
const LIMIT: Duration = Duration::from_secs(60);
const SLOW_STEP_MS: u64 = 600;
const CHUNK_STEP_MS: u64 = 100;
const BIG_TOOL_BYTES: usize = 2_097_152;
const BIG_REPLY_CHUNK_BYTES: usize = 65_536;
const BIG_REPLY_CHUNKS: usize = 24;
const MAX_LOCATIONS: usize = 20;
const LOCATION_CHARS: usize = 1_000;
const FLIPS_PAST_THE_CAP: usize = 1_500;
const FLIPS_FOR_BATCHES: usize = 250;
const BIG_CHUNK_BYTES: usize = 12 * 1024 * 1024;
const BIG_CHUNKS: usize = 3;
const HEAVY_TOOLS: usize = 450;
const HEAVY_TEXT_CHARS: usize = 1_000;
const NEWLINE_CHUNK_BYTES: usize = 2 * 1024 * 1024;
const MAX_RUNS_FOR_NEWLINES: usize = 5;
const BATCHES_WAIT_MS: u64 = 1_200;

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

fn tool_call(id: &str) -> Value {
    update(json!({ "sessionUpdate": "tool_call", "toolCallId": id, "title": "cat", "kind": "execute" }))
}

fn tool_done(id: &str, fields: Value) -> Value {
    let mut fields = fields;
    fields["sessionUpdate"] = json!("tool_call_update");
    fields["toolCallId"] = json!(id);
    fields["status"] = json!("completed");

    update(fields)
}

fn text_item(text: &str) -> Value {
    json!({ "type": "content", "content": { "type": "text", "text": text } })
}

fn wait(milliseconds: u64) -> Value {
    json!({ "wait_ms": milliseconds })
}

fn is_tool_or_status_update(line: &Value) -> bool {
    line.get("method").is_some()
        && line.get("id").is_none()
        && line["params"]["update"]["sessionUpdate"] != "agent_message_chunk"
}

struct Feeds {
    steers: Vec<Option<Steer>>,
    steer_sender: mpsc::UnboundedSender<Steer>,
    turn_sender: mpsc::UnboundedSender<Prompt>,
    stop_sender: mpsc::UnboundedSender<()>,
    late_prompts: Vec<Option<Prompt>>,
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
                &mut turns,
                &mut steer_receiver,
                &mut stop_receiver,
                &outbound_sender,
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
            Outbound::Entries(_) | Outbound::Steered { .. } => None,
        })
        .collect()
}

fn sent_entries(outbound: &[Outbound]) -> Vec<Vec<&Entry>> {
    outbound
        .iter()
        .filter_map(|message| match message {
            Outbound::Entries(entries) => Some(entries.entries.iter().collect()),
            Outbound::State(_) | Outbound::Steered { .. } => None,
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

fn slow_claude_replay() -> Vec<Value> {
    let mut script = fixture(CLAUDE, 0, 10);

    for line in fixture(CLAUDE, 11, 85) {
        let pause = is_tool_or_status_update(&line);
        script.push(line);
        if pause {
            script.push(wait(SLOW_STEP_MS));
        }
    }

    script
}

// GIVEN the agent replays a recorded Claude turn for prompt "p1"
// WHEN the runner drives the turn
// THEN the agent got initialize, a new session in "/work" with no MCP servers, the "bypassPermissions" mode, then the prompt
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
    assert_eq!(played.requests[1]["params"]["mcpServers"], json!([]));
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

// GIVEN the agent replays the same Claude turn slowly, so the runner flushes between updates
// WHEN the runner drives the turn
// THEN at least one flush holds a tool that is pending or in progress
// AND every such tool has no content
#[tokio::test(start_paused = true)]
async fn a_tool_that_is_still_running_is_sent_without_content() {
    let played = play(slow_claude_replay(), vec![prompt("p1", "Do these in order.")]).await;

    let mut unfinished = 0;
    for entry in sent_entries(&played.outbound).into_iter().flatten() {
        if entry.kind != EntryKind::Tool {
            continue;
        }

        let tool = &entry.body["tool"];
        if tool["status"] == "pending" || tool["status"] == "in_progress" {
            unfinished += 1;
            assert_eq!(tool["content"], json!([]));
        }
    }

    assert!(unfinished > 0);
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

// GIVEN the agent sends ten reply chunks, 100 ms apart
// WHEN the runner drives the turn
// THEN at most three messages carry the reply "p1:0" before the session goes idle
// AND the last of them holds all ten chunks
#[tokio::test(start_paused = true)]
async fn a_growing_reply_is_flushed_in_batches() {
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    for number in 0..10 {
        script.extend([wait(CHUNK_STEP_MS), chunk(&format!("c{number}"))]);
    }
    script.push(end_turn("turn"));

    let played = play(script, vec![prompt("p1", "go")]).await;

    let carrying_reply: Vec<_> = sent_entries(&played.outbound)
        .into_iter()
        .filter(|batch| batch.iter().any(|entry| entry.entry_id == "p1:0"))
        .collect();
    assert!(carrying_reply.len() <= 3);

    let everything: String = (0..10).map(|number| format!("c{number}")).collect();
    assert_eq!(reply_text(&latest(&played.outbound), "p1:0"), everything);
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

// GIVEN the agent starts a tool call that is in progress and the connection closes before it finishes
// WHEN the runner drives the turn
// THEN the last body sent for that tool entry has the status "failed"
#[tokio::test]
async fn a_tool_left_open_when_the_agent_dies_is_sent_as_failed() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        update(json!({ "sessionUpdate": "tool_call", "toolCallId": "t1", "title": "cat", "kind": "execute", "status": "in_progress" })),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let tools: Vec<_> = latest(&played.outbound)
        .into_values()
        .filter(|entry| entry.kind == EntryKind::Tool)
        .collect();
    assert_eq!(tools.len(), 1);
    assert_eq!(tools[0].body["tool"]["status"], "failed");
}

// GIVEN a Codex agent that refuses a new session before and after the "api-key" sign-in
// WHEN the runner drives a prompt
// THEN the agent got initialize, a new session, authenticate with "api-key", then a second new session
// AND the only outbound message is an error state with the reason "turn_failed"
// AND the runner reports that the setup failed
#[tokio::test]
async fn an_agent_that_stays_signed_out_fails_the_turn() {
    let played = play(fixture(CODEX, 0, 9), vec![prompt("p1", "go")]).await;

    assert_eq!(
        methods(&played),
        ["initialize", "session/new", "authenticate", "session/new"]
    );
    assert_eq!(played.requests[2]["params"]["methodId"], "api-key");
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

// GIVEN a Claude agent that does not offer the model "gpt-9", and a prompt that asks for it
// WHEN the runner drives the turn
// THEN the agent gets no config option change
// AND the prompt still runs
#[tokio::test]
async fn a_model_the_agent_does_not_offer_is_ignored() {
    let mut script = claude_setup();
    script.extend([prompt_request("turn"), end_turn("turn")]);
    let asking = Prompt {
        model: Some("gpt-9".to_owned()),
        ..prompt("p1", "go")
    };

    let played = play(script, vec![asking]).await;

    assert_eq!(
        methods(&played),
        ["initialize", "session/new", "session/set_mode", "session/prompt"]
    );
    assert_eq!(states(&played.outbound).last().map(|state| state.0), Some(State::Idle));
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

// GIVEN a tool call that completes with 101 empty text items
// WHEN the runner drives the turn
// THEN the tool entry keeps at most 100 items
// AND the tool is marked truncated
// AND the entry body is at most 1,100,000 bytes
#[tokio::test]
async fn a_tool_with_endless_items_is_cut_to_a_short_list() {
    let items: Vec<Value> = (0..=MAX_TOOL_ITEMS).map(|_| text_item("")).collect();
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        tool_call("endless"),
        tool_done("endless", json!({ "content": items })),
        end_turn("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let entry = &latest(&played.outbound)["tool:endless"];
    assert!(entry.body["tool"]["content"].as_array().unwrap().len() <= MAX_TOOL_ITEMS);
    assert_eq!(entry.body["tool"]["is_truncated"], true);
    assert!(serde_json::to_vec(&entry.body).unwrap().len() <= MAX_BODY_BYTES);
}

// GIVEN a tool call that completes with 1,048,576 bytes of text and 20 locations whose paths are 1,000 control characters
// WHEN the runner drives the turn
// THEN the tool entry body is at most 1,100,000 bytes
// AND the entry is the short form: only "Output cut at 1 MiB.", no locations, marked truncated
#[tokio::test]
async fn a_tool_entry_that_would_not_fit_is_sent_in_a_short_form() {
    let locations: Vec<Value> = (0..MAX_LOCATIONS)
        .map(|_| json!({ "path": "\u{1}".repeat(LOCATION_CHARS) }))
        .collect();
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        tool_call("heavy"),
        tool_done(
            "heavy",
            json!({ "content": [text_item(&"x".repeat(MAX_TOOL_TEXT_BYTES))], "locations": locations }),
        ),
        end_turn("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let entry = &latest(&played.outbound)["tool:heavy"];
    assert!(serde_json::to_vec(&entry.body).unwrap().len() <= MAX_BODY_BYTES);
    assert_eq!(
        entry.body["tool"]["content"],
        json!([{ "type": "text", "text": CUT_NOTE }])
    );
    assert_eq!(entry.body["tool"]["locations"], json!([]));
    assert_eq!(entry.body["tool"]["is_truncated"], true);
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

// GIVEN the agent opens 250 entries at once and then keeps the turn open for 1,200 ms
// WHEN the runner drives the turn
// THEN each timed flush sends one message of at most 100 entries
// AND the turn end sends the rest, so the messages carry 100, 100 and 50 entries
#[tokio::test(start_paused = true)]
async fn a_timed_flush_sends_one_batch_and_the_turn_end_sends_the_rest() {
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    script.extend((0..FLIPS_FOR_BATCHES).map(|number| if number % 2 == 0 { chunk("a") } else { thought("b") }));
    script.extend([wait(BATCHES_WAIT_MS), end_turn("turn")]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let sizes: Vec<usize> = sent_entries(&played.outbound).iter().map(Vec::len).collect();
    assert_eq!(sizes, [MAX_ENTRIES, MAX_ENTRIES, FLIPS_FOR_BATCHES - 2 * MAX_ENTRIES]);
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

// GIVEN the agent opens 450 tools whose titles are 1,000 four-byte characters and that each have 20 such locations
// WHEN the runner drives the turn
// THEN the turn stops keeping tools before the 450th
// AND the turn still ends
#[tokio::test(start_paused = true)]
async fn tool_titles_and_locations_count_against_the_byte_budget() {
    let heavy = "\u{1F600}".repeat(HEAVY_TEXT_CHARS);
    let locations: Vec<Value> = (0..MAX_LOCATIONS).map(|_| json!({ "path": heavy })).collect();
    let mut script = claude_setup();
    script.push(prompt_request("turn"));
    script.extend((0..HEAVY_TOOLS).map(|number| {
        update(json!({
            "sessionUpdate": "tool_call",
            "toolCallId": format!("heavy-{number}"),
            "title": heavy,
            "kind": "read",
            "locations": locations,
        }))
    }));
    script.push(end_turn("turn"));

    let played = play(script, vec![prompt("p1", "go")]).await;

    let kept = latest(&played.outbound).len();
    assert!(kept > 0 && kept < HEAVY_TOOLS);
    assert_eq!(played.ending, Ending::TurnsClosed);
}

// GIVEN the agent streams one 2 MiB reply chunk made only of newlines
// WHEN the runner drives the turn
// THEN every reply entry has text and a body of at most 1,100,000 bytes
// AND the entries keep all 2 MiB of newlines
// AND the reply is split into at most 5 entries
#[tokio::test(start_paused = true)]
async fn a_reply_that_escapes_to_twice_its_size_splits_into_a_few_entries() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        chunk(&"\n".repeat(NEWLINE_CHUNK_BYTES)),
        end_turn("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    let entries = latest(&played.outbound);
    assert!(entries.len() <= MAX_RUNS_FOR_NEWLINES);
    assert!(
        entries
            .values()
            .all(|entry| !entry.body["text"].as_str().unwrap().is_empty())
    );
    assert!(
        entries
            .values()
            .all(|entry| serde_json::to_vec(&entry.body).unwrap().len() <= MAX_BODY_BYTES)
    );
    let kept: usize = entries
        .values()
        .map(|entry| entry.body["text"].as_str().unwrap().len())
        .sum();
    assert_eq!(kept, NEWLINE_CHUNK_BYTES);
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

// GIVEN the Claude steer recording where steer "s1" is released and the agent answers injected
// WHEN the turn ends with no further update
// THEN the steer is reported after the last entries and before the idle state
#[tokio::test]
async fn an_injected_steer_is_reported_before_the_turn_goes_idle() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.extend(fixture(CLAUDE_STEER, 46, 46));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    let [reported] = steered_at(&played.outbound)[..] else {
        panic!("one steer report expected");
    };
    let last = played.outbound.len() - 1;
    assert!(matches!(&played.outbound[last], Outbound::State(state) if state.state == State::Idle));
    assert!(matches!(&played.outbound[reported - 1], Outbound::Entries(_)));
    assert_eq!(reported, last - 1);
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

// GIVEN steer "s1" was injected during prompt "p1" and "p1" has gone idle
// WHEN prompt "s1" then arrives on the turn channel
// THEN the session reports idle with the end_turn reason once more
// AND the agent got no second "session/prompt"
#[tokio::test(start_paused = true)]
async fn an_injected_prompt_that_is_skipped_still_reports_idle() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.extend(fixture(CLAUDE_STEER, 46, 46));
    script.push(wait(SETTLE_MS));

    let prompts = vec![prompt("p1", "go"), prompt("s1", "Stop")];
    let played = play_steered(script, prompts, vec![steer("s1", "Stop")]).await;

    let idle = (State::Idle, None, Some(StopReason::EndTurn));
    assert_eq!(states(&played.outbound).last(), Some(&idle));
    assert_eq!(states(&played.outbound).len(), 3);
    let prompts_sent = methods(&played)
        .into_iter()
        .filter(|method| *method == "session/prompt");
    assert_eq!(prompts_sent.count(), 1);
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

// GIVEN steer "s1" was injected and its turn has ended
// WHEN "s1" is sent again, then steer "s2" is sent, both with no turn running
// THEN "s1" is reported as injected again and "s2" as refused
// AND the agent got one "_session/steering" in all
#[tokio::test(start_paused = true)]
async fn a_steer_between_turns_is_answered_without_the_agent() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.extend(fixture(CLAUDE_STEER, 46, 46));
    script.extend([
        wait(SETTLE_MS),
        release(1),
        wait(SETTLE_MS),
        release(2),
        wait(SETTLE_MS),
    ]);

    let steers = vec![steer("s1", "Stop"), steer("s1", "Stop"), steer("s2", "Other")];
    let played = play_steered(script, vec![prompt("p1", "go")], steers).await;

    assert_eq!(
        steered(&played.outbound),
        [
            ("s1", SteerOutcome::Injected),
            ("s1", SteerOutcome::Injected),
            ("s2", SteerOutcome::Refused)
        ]
    );
    assert_eq!(
        methods(&played)
            .iter()
            .filter(|method| **method == "_session/steering")
            .count(),
        1
    );
}

// GIVEN the agent answers "_session/steering" with the recorded "promptRequired" answer
// WHEN the runner maps it
// THEN the steer is reported as refused
#[tokio::test]
async fn a_prompt_required_answer_refuses_the_steer() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 47, 48));
    script.extend(fixture(CLAUDE_STEER, 46, 46));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Refused)]);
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

// GIVEN an agent whose initialize answer has no steering capability
// WHEN a steer arrives mid-turn
// THEN the agent gets no "_session/steering"
// AND the steer is reported as refused
#[tokio::test(start_paused = true)]
async fn an_agent_without_steering_refuses_the_steer() {
    let mut script = fixture(CLAUDE_STEER, 0, 10);
    script[1]["result"].as_object_mut().unwrap().remove("_meta");
    script.extend([release(0), wait(SETTLE_MS)]);
    script.extend(fixture(CLAUDE_STEER, 46, 46));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(
        methods(&played),
        ["initialize", "session/new", "session/set_mode", "session/prompt"]
    );
    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Refused)]);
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

    let driving = drive(
        reader,
        writer,
        SESSION,
        &mut turns,
        &mut steers,
        &mut stops,
        &outbound_sender,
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

// GIVEN a steer whose text is "keep", a right-to-left override, "this" and a zero-width space
// WHEN the runner sends it to the agent
// THEN the text block the agent gets reads "keepthis"
#[tokio::test]
async fn a_steer_loses_hidden_characters_before_it_reaches_the_agent() {
    let mut script = fixture(CLAUDE_STEER, 0, 18);
    script.push(release(0));
    script.extend(fixture(CLAUDE_STEER, 19, 20));
    script.extend(fixture(CLAUDE_STEER, 46, 46));

    let steers = vec![steer("s1", "keep\u{202E}this\u{200B}")];
    let played = play_steered(script, vec![prompt("p1", "go")], steers).await;

    assert_eq!(played.requests[4]["params"]["prompt"][0]["text"], "keepthis");
}

// GIVEN the Codex steer transcript built from the codex-acp source, not recorded
// WHEN steer "s1" is released mid-turn and the agent answers injected
// THEN the agent got "_session/steering" for its session with the "promptRequired" idle behavior
// AND the steer is reported as injected
#[tokio::test]
async fn a_codex_steer_is_injected_mid_turn() {
    let mut script = fixture(CODEX_STEER_FROM_SOURCE, 0, 7);
    script.push(release(0));
    script.extend(fixture(CODEX_STEER_FROM_SOURCE, 8, 11));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(played.requests[4]["method"], "_session/steering");
    assert_eq!(played.requests[4]["params"]["sessionId"], CODEX_AGENT_SESSION);
    assert_eq!(
        played.requests[4]["params"]["_meta"],
        json!({ "steering": { "idleBehavior": "promptRequired" } })
    );
    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Injected)]);
}

// GIVEN the Codex steer transcript built from the codex-acp source, where the agent answers the steer with "failed"
// WHEN the runner maps it
// THEN the steer is reported as refused
#[tokio::test]
async fn a_failed_codex_steer_is_refused() {
    let failed = json!({ "jsonrpc": "2.0", "id": "steer", "result": { "outcome": "failed" } });
    let mut script = fixture(CODEX_STEER_FROM_SOURCE, 0, 7);
    script.extend([release(0), fixture(CODEX_STEER_FROM_SOURCE, 8, 8).remove(0), failed]);
    script.extend(fixture(CODEX_STEER_FROM_SOURCE, 11, 11));

    let played = play_steered(script, vec![prompt("p1", "go")], vec![steer("s1", "Stop")]).await;

    assert_eq!(steered(&played.outbound), [("s1", SteerOutcome::Refused)]);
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

// GIVEN a stop that arrives while the agent has not answered "initialize"
// WHEN the session waits for the agent
// THEN the session ends as abandoned
// AND the agent got no "session/new"
#[tokio::test(start_paused = true)]
async fn a_stop_while_the_agent_starts_abandons_it_before_any_prompt() {
    let mut script = fixture(CLAUDE, 0, 0);
    script.extend([stop(), wait(SETTLE_MS)]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(played.ending, Ending::Abandoned);
    assert!(!methods(&played).contains(&"session/new"));
}

// GIVEN the agent was asked "_session/steering" for steer "s1", has not answered, and keeps its pipes open
// WHEN a stop arrives, and then steer "s2" arrives
// THEN "s1" is refused at once, not 10 seconds later
// AND "s2" is refused too, and the agent gets no "_session/steering" after "session/cancel"
#[tokio::test(start_paused = true)]
async fn a_stop_refuses_the_steers_that_are_waiting_and_the_ones_that_follow() {
    let mut script = fixture(CLAUDE_STEER, 0, 10);
    script.extend([
        release(0),
        steering_request(),
        stop(),
        expect_cancel(),
        release(1),
        cancelled("b3735045-b05a-45dc-965b-94afbbff2c68"),
        wait(OPEN_PIPES_MS),
    ]);

    let steers = vec![steer("s1", "Stop"), steer("s2", "Other")];
    let played = play_steered(script, vec![prompt("p1", "go")], steers).await;

    assert_eq!(
        steered(&played.outbound),
        [("s1", SteerOutcome::Refused), ("s2", SteerOutcome::Refused)]
    );
    let reported = steered_at(&played.outbound)[0];
    assert_eq!(played.times[reported] - played.times[0], Duration::ZERO);
    let order = methods(&played);
    let cancelled_at = order.iter().position(|method| *method == "session/cancel").unwrap();
    assert!(!order[cancelled_at..].contains(&"_session/steering"));
}

// GIVEN a turn that was cancelled by a stop
// WHEN the agent answers the prompt with an error instead of "cancelled"
// THEN the session goes idle with the stop reason "cancelled", not error
#[tokio::test(start_paused = true)]
async fn an_error_answer_after_a_cancel_still_ends_idle_as_cancelled() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        stop(),
        expect_cancel(),
        json!({ "jsonrpc": "2.0", "id": "turn", "error": { "code": -32603, "message": "aborted" } }),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::Cancelled))
        ]
    );
}

fn open_tool() -> Value {
    update(
        json!({ "sessionUpdate": "tool_call", "toolCallId": "t1", "title": "cat", "kind": "execute", "status": "in_progress" }),
    )
}

fn last_tool_status(played: &Played) -> Value {
    let tools: Vec<_> = latest(&played.outbound)
        .into_values()
        .filter(|entry| entry.kind == EntryKind::Tool)
        .collect();
    assert_eq!(tools.len(), 1);

    tools[0].body["tool"]["status"].clone()
}

// GIVEN a tool call that is still in progress when a stop arrives
// WHEN the agent answers the prompt with "cancelled"
// THEN the last body sent for that tool entry has the status "failed"
#[tokio::test(start_paused = true)]
async fn a_tool_left_open_by_a_cancelled_turn_is_sent_as_failed() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        open_tool(),
        wait(SETTLE_MS),
        stop(),
        expect_cancel(),
        cancelled("turn"),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(last_tool_status(&played), "failed");
}

// GIVEN a tool call that is still in progress when a stop arrives and the agent never answers the cancel
// WHEN 35 seconds pass
// THEN the last body sent for that tool entry has the status "failed"
#[tokio::test(start_paused = true)]
async fn a_tool_left_open_by_an_abandoned_turn_is_sent_as_failed() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("turn"),
        open_tool(),
        wait(SETTLE_MS),
        stop(),
        expect_cancel(),
        wait(IGNORED_CANCEL_PIPES_MS),
    ]);

    let played = play(script, vec![prompt("p1", "go")]).await;

    assert_eq!(played.ending, Ending::Abandoned);
    assert_eq!(last_tool_status(&played), "failed");
}

// GIVEN a stop that is sent twice while the agent cancels
// AND one more stop and prompt "p2" that arrive together after the first turn ended
// WHEN the session starts the next turn
// THEN the second turn runs to its end with the reply "two"
// AND the agent gets "session/cancel" once
#[tokio::test(start_paused = true)]
async fn a_repeated_stop_does_not_cancel_the_next_turn() {
    let mut script = claude_setup();
    script.extend([
        prompt_request("first"),
        chunk("one"),
        stop(),
        expect_cancel(),
        stop(),
        cancelled("first"),
        wait(SETTLE_MS),
        stop(),
        json!({ "release_prompt": 0 }),
        prompt_request("second"),
        chunk("two"),
        end_turn("second"),
    ]);

    let played = play_fed(script, vec![prompt("p1", "one")], Vec::new(), vec![prompt("p2", "two")]).await;

    assert_eq!(
        states(&played.outbound),
        [
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::Cancelled)),
            (State::Running, None, None),
            (State::Idle, None, Some(StopReason::EndTurn)),
        ]
    );
    assert_eq!(reply_text(&latest(&played.outbound), "p2:0"), "two");
    assert_eq!(
        methods(&played)
            .iter()
            .filter(|method| **method == "session/cancel")
            .count(),
        1
    );
}
