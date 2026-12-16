use std::time::Duration;

use denrei_runner::runner::Backoff;

const NOMINAL_SECONDS: [u64; 7] = [1, 2, 4, 8, 16, 30, 30];
const LONG_UPTIME: Duration = Duration::from_secs(60);

fn is_jittered(delay: Duration, nominal_seconds: u64) -> bool {
    let nominal = Duration::from_secs(nominal_seconds);

    delay >= nominal / 2 && delay <= nominal
}

// GIVEN a runner that fails to connect seven times in a row
// WHEN the delay is read each time
// THEN delay n is between half and all of 1, 2, 4, 8, 16, 30 and 30 seconds
// AND after 60 seconds up the next delay is between half and all of 1 second
#[test]
fn backoff_delays_are_jittered_and_reset_after_a_long_uptime() {
    let mut backoff = Backoff::new();
    let mut delays = Vec::new();

    for nominal_seconds in NOMINAL_SECONDS {
        let delay = backoff.next_delay(Duration::ZERO);

        assert!(is_jittered(delay, nominal_seconds), "{delay:?} for {nominal_seconds} s");
        delays.push((delay, nominal_seconds));
    }
    assert!(
        delays
            .iter()
            .any(|(delay, nominal_seconds)| *delay != Duration::from_secs(*nominal_seconds)),
        "{delays:?} are all nominal"
    );
    let delay = backoff.next_delay(LONG_UPTIME);
    assert!(is_jittered(delay, 1), "{delay:?} after a long uptime");
}
