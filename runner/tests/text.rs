use denrei_runner::text::strip_invisible;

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
