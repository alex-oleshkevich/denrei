use std::ops::RangeInclusive;

use laravel::validation::{Field, RuleError, ValidationRule};

/// In a name they make it pose as another, look empty, or display reversed.
const INVISIBLE_FORMAT_CHARACTERS: [RangeInclusive<char>; 24] = [
    '\u{00AD}'..='\u{00AD}',
    '\u{0600}'..='\u{0605}',
    '\u{061C}'..='\u{061C}',
    '\u{06DD}'..='\u{06DD}',
    '\u{070F}'..='\u{070F}',
    '\u{0890}'..='\u{0891}',
    '\u{08E2}'..='\u{08E2}',
    '\u{115F}'..='\u{1160}',
    '\u{180E}'..='\u{180E}',
    '\u{200B}'..='\u{200F}',
    '\u{2028}'..='\u{202E}',
    '\u{2060}'..='\u{2064}',
    '\u{2066}'..='\u{206F}',
    '\u{3164}'..='\u{3164}',
    '\u{FEFF}'..='\u{FEFF}',
    '\u{FFA0}'..='\u{FFA0}',
    '\u{FFF9}'..='\u{FFFB}',
    '\u{110BD}'..='\u{110BD}',
    '\u{110CD}'..='\u{110CD}',
    '\u{13430}'..='\u{1343F}',
    '\u{1BCA0}'..='\u{1BCA3}',
    '\u{1D173}'..='\u{1D17A}',
    '\u{E0001}'..='\u{E0001}',
    '\u{E0020}'..='\u{E007F}',
];

/// A name reaches email headers and other people's screens, where those break the message or hide what it says.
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

pub fn strip_hidden_characters(text: &str) -> String {
    text.chars().filter(|character| !is_hidden(*character)).collect()
}

fn is_hidden(character: char) -> bool {
    character.is_control()
        || INVISIBLE_FORMAT_CHARACTERS
            .iter()
            .any(|range| range.contains(&character))
}

pub struct MimeType;

impl ValidationRule for MimeType {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        let is_token = |part: &str| {
            part.starts_with(|first: char| first.is_ascii_lowercase() || first.is_ascii_digit())
                && part.chars().all(|character| {
                    character.is_ascii_lowercase() || character.is_ascii_digit() || ".+-".contains(character)
                })
        };
        match field.value.and_then(|value| value.as_str()) {
            Some(text)
                if !text
                    .split_once('/')
                    .is_some_and(|(kind, subtype)| is_token(kind) && is_token(subtype)) =>
            {
                Err(field.reject("The :attribute must be a lowercase MIME type like image/png."))
            }
            _ => Ok(()),
        }
    }
}
