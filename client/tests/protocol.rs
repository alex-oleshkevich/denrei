use denrei_client::protocol::{Hello, parse_version};

fn hello() -> Hello {
    Hello {
        name: "laptop".to_owned(),
        labels: vec!["os=linux".to_owned(), "team=infra".to_owned()],
        runner_version: "0.2.0".to_owned(),
        max_running: 2,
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
