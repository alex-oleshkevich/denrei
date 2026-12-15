use app::runner::{AgentState, CLOSE_UNAUTHENTICATED, Close, RunnerConfig, RunnerKey, RunnerRegistry};
use laravel::str::uuid;
use tokio::sync::mpsc;

const SOCKET_CAP: usize = 20;

fn runner_key() -> RunnerKey {
    RunnerKey {
        workspace_id: uuid(),
        user_id: uuid(),
    }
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
    assert_eq!(config.hello_timeout.as_secs(), 10);
}

// GIVEN a runner key
// WHEN it is unknown, then starting, then registered, then set to Asking
// THEN the state is Disconnected, Starting, Idle, Asking, and a stale generation cannot write
#[test]
fn the_registry_reports_the_state_of_a_runner() {
    let registry = RunnerRegistry::default();
    let key = runner_key();
    assert_eq!(registry.state(&key), AgentState::Disconnected);

    registry.start(key.clone(), mpsc::channel(1).0);
    assert_eq!(registry.state(&key), AgentState::Starting);

    let generation = registry.register(key.clone(), mpsc::channel(1).0);
    assert_eq!(registry.state(&key), AgentState::Idle);

    assert!(registry.set_state(&key, generation, AgentState::Asking));
    assert_eq!(registry.state(&key), AgentState::Asking);

    let newer = registry.register(key.clone(), mpsc::channel(1).0);
    assert!(!registry.set_state(&key, generation, AgentState::Working));
    assert!(registry.set_state(&key, newer, AgentState::Working));
}

// GIVEN a socket that has started but not said hello
// WHEN its runner is closed with 4401
// THEN the socket's receiver gets 4401, and once it is forgotten the runner reads disconnected
#[test]
fn close_reaches_a_socket_that_has_not_said_hello() {
    let registry = RunnerRegistry::default();
    let key = runner_key();
    let (sender, mut receiver) = mpsc::channel(1);

    let socket_id = registry.start(key.clone(), sender);
    assert_eq!(registry.state(&key), AgentState::Starting);

    registry.close(&key, Close::new(CLOSE_UNAUTHENTICATED, "runner deleted"));
    let close = receiver.try_recv().unwrap();
    assert_eq!((close.code, close.reason.as_str()), (4401, "runner deleted"));

    registry.forget(&key, socket_id);
    assert_eq!(registry.state(&key), AgentState::Disconnected);
}
