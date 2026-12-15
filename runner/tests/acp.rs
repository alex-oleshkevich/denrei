#![expect(clippy::unwrap_used, reason = "test helpers panic on failure")]

use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use denrei_client::protocol::MAX_ENTRIES;
use denrei_client::protocol::{Entry, EntryKind, ErrorReason, MAX_BODY_BYTES, Prompt, State, StopReason};
use denrei_runner::acp::{
    CUT_NOTE, Ending, MAX_RUN_BYTES, MAX_TOOL_ITEMS, MAX_TOOL_TEXT_BYTES, MAX_TURN_BYTES, MAX_TURN_ENTRIES, Outbound,
    drive,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream};
use tokio::sync::mpsc;
use tokio::time::{sleep, timeout};

const SESSION: &str = "0192f0a0-1111-7000-8000-000000000001";
const AGENT_SESSION: &str = "9a29a1cf-9d60-48a1-9dec-7da925eb7af1";
const CLAUDE: &str = include_str!("fixtures/claude.jsonl");
const CODEX: &str = include_str!("fixtures/codex.jsonl");
const PIPE_BYTES: usize = 8 * 1024 * 1024;
const OUTBOUND_CAPACITY: usize = 1024;
const LIMIT: Duration = Duration::from_secs(30);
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
    outbound: Vec<Outbound>,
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

async fn replay(script: Vec<Value>, pipe: DuplexStream) -> Vec<Value> {
    let (reader, mut writer) = tokio::io::split(pipe);
    let mut reader = BufReader::new(reader);
    let mut real_ids: HashMap<String, Value> = HashMap::new();
    let mut requests = Vec::new();

    for mut line in script {
        if let Some(milliseconds) = line.get("wait_ms").and_then(Value::as_u64) {
            sleep(Duration::from_millis(milliseconds)).await;
        } else if line.get("method").is_some() && line.get("id").is_some() {
            let mut text = String::new();
            if reader.read_line(&mut text).await.unwrap() == 0 {
                break;
            }

            let request: Value = serde_json::from_str(&text).unwrap();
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

    requests
}

async fn play(script: Vec<Value>, prompts: Vec<Prompt>) -> Played {
    let (drive_end, agent_end) = tokio::io::duplex(PIPE_BYTES);
    let agent = tokio::spawn(replay(script, agent_end));
    let (reader, writer) = tokio::io::split(drive_end);

    let (turn_sender, mut turns) = mpsc::unbounded_channel();
    for prompt in prompts {
        turn_sender.send(prompt).unwrap();
    }
    drop(turn_sender);

    let (outbound_sender, mut outbound_receiver) = mpsc::channel(OUTBOUND_CAPACITY);
    let ending = timeout(LIMIT, drive(reader, writer, SESSION, &mut turns, &outbound_sender))
        .await
        .unwrap();
    drop(outbound_sender);

    let mut outbound = Vec::new();
    while let Some(message) = outbound_receiver.recv().await {
        outbound.push(message);
    }

    Played {
        ending,
        outbound,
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
            Outbound::Entries(_) => None,
        })
        .collect()
}

fn sent_entries(outbound: &[Outbound]) -> Vec<Vec<&Entry>> {
    outbound
        .iter()
        .filter_map(|message| match message {
            Outbound::Entries(entries) => Some(entries.entries.iter().collect()),
            Outbound::State(_) => None,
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
