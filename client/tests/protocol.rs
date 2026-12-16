use denrei_client::protocol::{Entries, Hello, SteerOutcome, SteerReply, parse_version};
use serde_json::{Value, json};

fn hello() -> Hello {
    Hello {
        name: "laptop".to_owned(),
        labels: vec!["os=linux".to_owned(), "team=infra".to_owned()],
        runner_version: "0.2.0".to_owned(),
        max_running: 2,
        running: None,
    }
}

fn labels(count: usize) -> Vec<String> {
    (0..count).map(|index| format!("k{index}=v")).collect()
}

// AC-14
// GIVEN a valid hello and hellos with a bad name, bad labels, a bad version or a bad max_running
// WHEN each is validated
// THEN the valid one passes and each bad one is refused with its reason
// AND the version "0.10.2" reads as [0, 10, 2]
#[test]
fn hello_validation() {
    assert_eq!(hello().validate(), Ok(()));

    let cases = [
        (
            "bad runner name",
            Hello {
                name: String::new(),
                ..hello()
            },
        ),
        (
            "bad runner name",
            Hello {
                name: "-x".to_owned(),
                ..hello()
            },
        ),
        (
            "bad runner name",
            Hello {
                name: "a".repeat(65),
                ..hello()
            },
        ),
        (
            "too many labels",
            Hello {
                labels: labels(17),
                ..hello()
            },
        ),
        (
            "bad label",
            Hello {
                labels: vec!["Team=x".to_owned()],
                ..hello()
            },
        ),
        (
            "bad label",
            Hello {
                labels: vec!["team=".to_owned()],
                ..hello()
            },
        ),
        (
            "repeated label key",
            Hello {
                labels: vec!["a=1".to_owned(), "a=2".to_owned()],
                ..hello()
            },
        ),
        (
            "bad runner_version",
            Hello {
                runner_version: "0.2".to_owned(),
                ..hello()
            },
        ),
        (
            "bad runner_version",
            Hello {
                runner_version: "x.y.z".to_owned(),
                ..hello()
            },
        ),
        (
            "max_running must be 1 to 16",
            Hello {
                max_running: 0,
                ..hello()
            },
        ),
        (
            "max_running must be 1 to 16",
            Hello {
                max_running: 17,
                ..hello()
            },
        ),
    ];

    for (reason, hello) in cases {
        assert_eq!(hello.validate(), Err(reason));
    }
    assert_eq!(parse_version("0.10.2"), Some([0, 10, 2]));
}

// GIVEN hellos listing 500 and 501 running sessions
// WHEN each is validated
// THEN the 500 passes and the 501 is refused with "too many running sessions"
#[test]
fn a_hello_lists_at_most_500_running_sessions() {
    let running = |count: usize| Hello {
        running: Some(vec!["s".to_owned(); count]),
        ..hello()
    };

    assert_eq!(running(500).validate(), Ok(()));
    assert_eq!(running(501).validate(), Err("too many running sessions"));
}

fn entries(entry_id: &str, kind: &str, body: Value) -> serde_json::Result<Entries> {
    serde_json::from_value(json!({
        "session_id": "s",
        "entries": [{ "entry_id": entry_id, "kind": kind, "body": body }],
    }))
}

fn tool_body(title: &str, locations: usize) -> Value {
    json!({ "tool": {
        "title": title,
        "kind": "execute",
        "status": "completed",
        "content": [],
        "locations": vec![json!({ "path": "/work/a", "line": null }); locations],
        "is_truncated": false,
    } })
}

// AC-15
// GIVEN 101 entries
// WHEN they are validated
// THEN they are refused with "too many entries"
#[test]
fn entries_over_the_batch_cap_are_refused() {
    let entry = json!({ "entry_id": "p:0", "kind": "reply", "body": { "text": "x" } });
    let batch: Entries = serde_json::from_value(json!({ "session_id": "s", "entries": vec![entry; 101] })).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "too many entries");
}

// AC-15
// GIVEN an entry with an empty entry_id and one with 201 chars
// WHEN each is validated
// THEN each is refused with "invalid entry_id"
#[test]
fn entry_ids_outside_one_to_two_hundred_chars_are_refused() {
    for entry_id in [String::new(), "a".repeat(201)] {
        let batch = entries(&entry_id, "reply", json!({ "text": "x" })).unwrap();

        assert_eq!(batch.validate().unwrap_err(), "invalid entry_id");
    }
}

// AC-15
// GIVEN an entry of kind "prompt"
// WHEN the entries are read
// THEN they are refused, since a runner may send only reply, thought and tool
#[test]
fn entries_of_another_kind_are_refused() {
    let batch = json!({
        "session_id": "s",
        "entries": [{ "entry_id": "p:0", "kind": "prompt", "body": { "text": "x" } }],
    });

    assert!(serde_json::from_value::<Entries>(batch).is_err());
}

// AC-15
// GIVEN a reply body with a field other than text
// WHEN it is validated
// THEN it is refused with "invalid entry"
#[test]
fn a_reply_body_with_another_field_is_refused() {
    let batch = entries("p:0", "reply", json!({ "txt": "x" })).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry");
}

// AC-15
// GIVEN a tool whose title has 1,001 chars
// WHEN it is validated
// THEN it is refused with "invalid entry"
#[test]
fn a_tool_title_over_the_cap_is_refused() {
    let batch = entries("tool:a", "tool", tool_body(&"t".repeat(1_001), 0)).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry");
}

// AC-15
// GIVEN a tool with 101 locations
// WHEN it is validated
// THEN it is refused with "invalid entry"
#[test]
fn a_tool_with_too_many_locations_is_refused() {
    let batch = entries("tool:a", "tool", tool_body("git status", 101)).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry");
}

// AC-15
// GIVEN a thought whose started_at has 65 chars
// WHEN it is validated
// THEN it is refused with "invalid entry"
#[test]
fn a_thought_time_over_the_cap_is_refused() {
    let body = json!({ "text": "hm", "started_at": "2".repeat(65), "ended_at": null });
    let batch = entries("p:0", "thought", body).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry");
}

// AC-15
// GIVEN a reply body over 1,100,000 bytes
// WHEN it is validated
// THEN it is refused with "entry too large"
#[test]
fn a_body_over_the_size_cap_is_refused() {
    let batch = entries("p:0", "reply", json!({ "text": "x".repeat(1_100_000) })).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "entry too large");
}

// AC-15
// GIVEN a valid tool body whose text content carries an extra field "raw"
// WHEN it is validated
// THEN it is accepted
// AND the returned body has no "raw"
#[test]
fn a_tool_body_keeps_only_known_fields() {
    let mut body = tool_body("git status", 1);
    body["tool"]["content"] = json!([{ "type": "text", "text": "ok", "raw": 1 }]);
    let batch = entries("tool:a", "tool", body).unwrap();

    let accepted = batch.validate().unwrap();

    assert_eq!(
        accepted[0].body["tool"]["content"],
        json!([{ "type": "text", "text": "ok" }])
    );
}

// AC-15
// GIVEN an entry whose entry_id holds a NUL
// WHEN it is validated
// THEN it is refused with "invalid entry_id"
#[test]
fn an_entry_id_with_a_nul_is_refused() {
    let batch = entries("p:\u{0}0", "reply", json!({ "text": "x" })).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry_id");
}

// AC-15
// GIVEN a reply, and a tool whose content holds a NUL
// WHEN each is validated
// THEN each is refused with "invalid entry"
#[test]
fn a_body_with_a_nul_is_refused() {
    let mut tool = tool_body("git status", 1);
    tool["tool"]["content"] = json!([{ "type": "text", "text": "a\u{0}b" }]);

    for (kind, body) in [("reply", json!({ "text": "a\u{0}b" })), ("tool", tool)] {
        let batch = entries("p:0", kind, body).unwrap();

        assert_eq!(batch.validate().unwrap_err(), "invalid entry");
    }
}

// AC-15
// GIVEN two entries with the same entry_id in one batch
// WHEN they are validated
// THEN they are refused with "invalid entry_id"
#[test]
fn a_repeated_entry_id_in_one_batch_is_refused() {
    let entry = json!({ "entry_id": "p:0", "kind": "reply", "body": { "text": "x" } });
    let batch = json!({ "session_id": "s", "entries": [entry.clone(), entry] });
    let batch: Entries = serde_json::from_value(batch).unwrap();

    assert_eq!(batch.validate().unwrap_err(), "invalid entry_id");
}

// GIVEN a steer reply for session "s" and prompt "p" with each outcome
// WHEN it is written as JSON
// THEN the outcome reads "injected" or "refused"
#[test]
fn a_steer_reply_names_its_session_prompt_and_outcome() {
    let reply = |outcome| SteerReply {
        session_id: "s".to_owned(),
        prompt_id: "p".to_owned(),
        outcome,
    };

    assert_eq!(
        serde_json::to_value(reply(SteerOutcome::Injected)).unwrap(),
        json!({ "session_id": "s", "prompt_id": "p", "outcome": "injected" })
    );
    assert_eq!(
        serde_json::to_value(reply(SteerOutcome::Refused)).unwrap()["outcome"],
        "refused"
    );
}
