//! Validation rules that more than one form uses.

use std::ops::RangeInclusive;

use laravel::validation::{Field, RuleError, ValidationRule};

/// Invisible characters that change how text reads: soft hyphen, zero-width characters and marks, bidi embeddings and
/// isolates, and the byte-order mark. In a name they make it pose as another or display reversed.
const INVISIBLE_FORMAT_CHARACTERS: [RangeInclusive<char>; 5] = [
    '\u{00AD}'..='\u{00AD}',
    '\u{200B}'..='\u{200F}',
    '\u{202A}'..='\u{202E}',
    '\u{2066}'..='\u{2069}',
    '\u{FEFF}'..='\u{FEFF}',
];

/// Rejects text with a control character (NUL, CR, LF...) or an invisible format character. A name reaches email
/// headers and other people's screens, where those break the message or hide what the name says.
pub struct NoHiddenCharacters;

impl ValidationRule for NoHiddenCharacters {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        match field.value.and_then(|value| value.as_str()) {
            Some(text) if text.chars().any(is_hidden) => {
                Err(field.reject("The :attribute must not contain control or invisible characters."))
            }
            _ => Ok(()),
        }
    }
}

/// The text without the characters `NoHiddenCharacters` rejects, for names that come from another service.
pub fn strip_hidden_characters(text: &str) -> String {
    text.chars().filter(|character| !is_hidden(*character)).collect()
}

fn is_hidden(character: char) -> bool {
    character.is_control()
        || INVISIBLE_FORMAT_CHARACTERS
            .iter()
            .any(|range| range.contains(&character))
}
