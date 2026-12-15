use app::runner::{AcpTraffic, AgentState, RunnerConfig, RunnerHello, RunnerKey, RunnerRegistry};
use laravel::str::uuid;
use serde_json::{Value, json};
use tokio::sync::mpsc;

const URL_SAFE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const SOCKET_CAP: usize = 20;

fn encode(text: &str) -> String {
    let mut encoded = String::new();

    for chunk in text.as_bytes().chunks(3) {
        let block = chunk.iter().enumerate().fold(0_u32, |block, (index, byte)| {
            block | u32::from(*byte) << (16 - 8 * index)
        });
        for index in 0..=chunk.len() {
            encoded.push(char::from(URL_SAFE[(block >> (18 - 6 * index) & 63) as usize]));
        }
    }

    encoded
}

fn hello(value: Value) -> Result<RunnerHello, &'static str> {
    RunnerHello::parse(&encode(&value.to_string()))
}

fn runner_key() -> RunnerKey {
    RunnerKey {
        workspace_id: uuid(),
        user_id: uuid(),
    }
}

fn request(id: Value, method: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method })
}

fn response(id: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": {} })
}

// GIVEN a hello with an agent, a runner name and labels
// WHEN it is parsed
// THEN the names and the labels come back
#[test]
fn a_valid_hello_parses() {
    let parsed = hello(json!({ "agent": "Builder", "name": "laptop", "labels": ["os=macos", "team=infra"] })).unwrap();

    assert_eq!(parsed.name, "laptop");
    assert_eq!(parsed.label_map()["team"], "infra");
}

// AC-45
// GIVEN a hello without an agent and one with an agent from an old runner
// WHEN each is parsed
// THEN both parse
#[test]
fn a_hello_parses_with_or_without_an_agent() {
    assert_eq!(hello(json!({ "name": "laptop", "labels": [] })).unwrap().name, "laptop");
    assert_eq!(
        hello(json!({ "agent": "Builder", "name": "laptop", "labels": [] }))
            .unwrap()
            .name,
        "laptop"
    );
}

// AC-10
// GIVEN a hello with a bad name, a bad or repeated label key, a bad value, 17 labels, bad base64 or more than 2 KB
// WHEN it is parsed
// THEN it is refused
#[test]
fn a_bad_hello_is_refused() {
    let labels = |count: usize| (0..count).map(|index| format!("k{index}=v")).collect::<Vec<_>>();
    let bad = [
        json!({ "agent": "Builder", "name": "lap top", "labels": [] }),
        json!({ "agent": "Builder", "name": "a".repeat(65), "labels": [] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": ["Os=macos"] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": ["os"] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": ["os=mac os"] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": ["os="] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": ["os=a", "os=b"] }),
        json!({ "agent": "Builder", "name": "laptop", "labels": labels(17) }),
        json!({ "agent": "Builder", "name": "laptop" }),
    ];

    for value in bad {
        assert!(hello(value.clone()).is_err(), "{value}");
    }
    assert!(hello(json!({ "agent": "Builder", "name": "laptop", "labels": labels(16) })).is_ok());
    assert!(RunnerHello::parse("not base64!").is_err());
    assert!(RunnerHello::parse(&"A".repeat(2049)).is_err());
}

// AC-10
// GIVEN a connection with 20 open sockets
// WHEN a 21st opens
// THEN it is refused until one closes
#[test]
fn the_21st_socket_of_a_connection_is_refused() {
    let registry = RunnerRegistry::default();
    let connection_id = uuid();

    for _ in 0..SOCKET_CAP {
        assert!(registry.open_socket(connection_id));
    }
    assert!(!registry.open_socket(connection_id));

    registry.close_socket(connection_id);
    assert!(registry.open_socket(connection_id));
}

#[test]
fn the_config_defaults_are_the_production_timings() {
    let config = RunnerConfig::default();

    assert_eq!(config.ping_every.as_secs(), 15);
    assert_eq!(config.heartbeat_timeout.as_secs(), 30);
    assert_eq!(config.initialize_timeout.as_secs(), 60);
}

// GIVEN a runner key
// WHEN it is unknown, then starting, then registered, then set to Asking
// THEN the state is Disconnected, Starting, Idle, Asking, and a stale generation cannot write
#[test]
fn the_registry_reports_the_state_of_a_runner() {
    let registry = RunnerRegistry::default();
    let key = runner_key();
    assert_eq!(registry.state(&key), AgentState::Disconnected);

    registry.start(key.clone());
    assert_eq!(registry.state(&key), AgentState::Starting);

    let generation = registry.register(key.clone(), mpsc::channel(1).0);
    assert_eq!(registry.state(&key), AgentState::Idle);

    assert!(registry.set_state(&key, generation, AgentState::Asking));
    assert_eq!(registry.state(&key), AgentState::Asking);

    let newer = registry.register(key.clone(), mpsc::channel(1).0);
    assert!(!registry.set_state(&key, generation, AgentState::Working));
    assert!(registry.set_state(&key, newer, AgentState::Working));
}

// AC-22
// GIVEN a fresh AcpTraffic
// WHEN the host prompts 7, the agent asks "p1", the host answers "p1", the agent answers 7
// THEN Working, Asking, Working, Idle
#[test]
fn a_turn_moves_the_state_through_working_and_asking() {
    let mut traffic = AcpTraffic::default();
    assert_eq!(traffic.state(), AgentState::Idle);

    traffic.host_sent(&request(json!(7), "session/prompt"));
    assert_eq!(traffic.state(), AgentState::Working);

    traffic.agent_sent(&request(json!("p1"), "session/request_permission"));
    assert_eq!(traffic.state(), AgentState::Asking);

    traffic.host_sent(&response(json!("p1")));
    assert_eq!(traffic.state(), AgentState::Working);

    traffic.agent_sent(&response(json!(7)));
    assert_eq!(traffic.state(), AgentState::Idle);
}

// AC-22
// GIVEN prompts 7 and 8 in flight
// WHEN 7 gets an error response
// THEN Working until 8 is answered
#[test]
fn working_lasts_until_the_last_prompt_is_answered() {
    let mut traffic = AcpTraffic::default();
    traffic.host_sent(&request(json!(7), "session/prompt"));
    traffic.host_sent(&request(json!(8), "session/prompt"));

    traffic.agent_sent(&json!({ "jsonrpc": "2.0", "id": 7, "error": { "code": -1, "message": "x" } }));
    assert_eq!(traffic.state(), AgentState::Working);

    traffic.agent_sent(&response(json!(8)));
    assert_eq!(traffic.state(), AgentState::Idle);
}

// AC-22
// GIVEN a permission request answered while no prompt is open
// WHEN the host answers it
// THEN Idle
#[test]
fn a_permission_answered_with_no_prompt_is_idle() {
    let mut traffic = AcpTraffic::default();
    traffic.agent_sent(&request(json!(1), "session/request_permission"));
    traffic.host_sent(&response(json!(1)));

    assert_eq!(traffic.state(), AgentState::Idle);
}

// AC-23
// GIVEN prompt 7 in flight
// WHEN the agent sends a response with id 8, a response with id "7", a notification or a request with an id over 128 bytes
// THEN the state stays Working
#[test]
fn unknown_ids_and_notifications_change_nothing() {
    let mut traffic = AcpTraffic::default();
    traffic.host_sent(&request(json!(7), "session/prompt"));

    traffic.agent_sent(&response(json!(8)));
    traffic.agent_sent(&response(json!("7")));
    traffic.agent_sent(&json!({ "jsonrpc": "2.0", "method": "session/update" }));
    traffic.agent_sent(&request(json!("x".repeat(129)), "session/request_permission"));

    assert_eq!(traffic.state(), AgentState::Working);
}
