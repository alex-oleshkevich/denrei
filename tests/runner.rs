use app::runner::RunnerRegistry;
use laravel::str::uuid;

const SOCKET_CAP: usize = 20;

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
