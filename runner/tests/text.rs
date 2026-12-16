use denrei_runner::text::{rfc3339, strip_invisible};

const INVISIBLE: [char; 17] = [
    '\u{200B}', '\u{200C}', '\u{200D}', '\u{2060}', '\u{FEFF}', '\u{200E}', '\u{200F}', '\u{061C}', '\u{202A}',
    '\u{202B}', '\u{202C}', '\u{202D}', '\u{202E}', '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}',
];

// GIVEN the text "a", a right-to-left override, "b", a zero-width space and "c"
// WHEN we strip the invisible characters
// THEN the text reads "abc"
// AND each character on the hidden-character list is removed on its own
#[test]
fn hidden_characters_are_removed_from_a_prompt() {
    assert_eq!(strip_invisible("a\u{202E}b\u{200B}c"), "abc");

    for hidden in INVISIBLE {
        assert_eq!(strip_invisible(&format!("x{hidden}y")), "xy", "U+{:04X}", hidden as u32);
    }
}

// GIVEN the text "héllo 👋", a newline, a tab and "x"
// WHEN we strip the invisible characters
// THEN the text is unchanged
#[test]
fn visible_text_is_left_alone() {
    assert_eq!(strip_invisible("héllo 👋\n\tx"), "héllo 👋\n\tx");
}

// GIVEN the Unix times 0, 1797858000 and 951782400
// WHEN we format each as RFC 3339
// THEN they read 1970-01-01T00:00:00Z, 2026-12-21T13:00:00Z and 2000-02-29T00:00:00Z
#[test]
fn unix_seconds_become_rfc3339_timestamps() {
    let cases = [
        (0, "1970-01-01T00:00:00Z"),
        (1_797_858_000, "2026-12-21T13:00:00Z"),
        (951_782_400, "2000-02-29T00:00:00Z"),
    ];

    for (seconds, expected) in cases {
        assert_eq!(rfc3339(seconds), expected);
    }
}
