use std::sync::LazyLock;

use laravel::mail::{Mailable, Message};
use laravel::validation::regex::Regex;
use laravel::view::{data, view};

use crate::rules::strip_hidden_characters;

const EXCERPT_LIMIT: usize = 300;
const SCANNED_LIMIT: usize = 2000;
const SENTENCE_ENDS: [&str; 3] = [". ", "! ", "? "];

static CODE_BLOCK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?ms)^[ \t]*(?:```.*?(?:^[ \t]*```[^\n]*|\z)|~~~.*?(?:^[ \t]*~~~[^\n]*|\z))")
        .unwrap_or_else(|error| panic!("Invalid code block pattern: {error}"))
});
static LINK: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"!?\[([^\[\]]*)\]\((?:[^()]|\([^()]*\))*\)")
        .unwrap_or_else(|error| panic!("Invalid link pattern: {error}"))
});

pub struct AgentStoppedEmail {
    pub agent_name: String,
    pub issue: String,
    pub is_asking: bool,
    pub is_failed: bool,
    pub excerpt: String,
    pub url: String,
    pub settings_url: String,
}

impl Mailable for AgentStoppedEmail {
    fn build(&self) -> laravel::Result<Message> {
        Ok(Message::new().subject(self.issue.clone()).view(view(
            "mail.agent-stopped-email",
            data! {
                agent_name => self.agent_name,
                issue => self.issue,
                is_asking => self.is_asking,
                is_failed => self.is_failed,
                excerpt => self.excerpt,
                url => self.url,
                settings_url => self.settings_url,
            },
        )))
    }
}

/// Markdown from an agent or a person as one line: no code blocks, no hidden characters, no addresses.
pub fn plain_text(markdown: &str) -> String {
    let prose = CODE_BLOCK.replace_all(markdown, " ");
    // A reply has no length cap, and the link pattern is slow on a long run of "[".
    let skipped = prose.chars().count().saturating_sub(SCANNED_LIMIT);
    let tail: String = prose.chars().skip(skipped).collect();

    LINK.replace_all(&tail, "$1")
        .split_whitespace()
        .map(strip_hidden_characters)
        .filter(|word| !word.chars().all(|character| matches!(character, '#' | '>')))
        .map(|word| if is_address(&word) { "[link]".to_owned() } else { word })
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn last_sentences(markdown: &str) -> String {
    let text = plain_text(markdown).replace(['*', '`'], "");
    let skipped = text.chars().count().saturating_sub(EXCERPT_LIMIT);
    let tail: String = text.chars().skip(skipped).collect();
    let sentence_start = SENTENCE_ENDS.iter().filter_map(|end| tail.find(end)).min();

    match sentence_start.filter(|_| skipped > 0) {
        Some(end) if end + 2 < tail.len() => tail[end + 2..].to_owned(),
        _ => tail,
    }
}

fn is_address(word: &str) -> bool {
    let word = word.to_lowercase();
    let is_email = word
        .split_once('@')
        .is_some_and(|(name, domain)| !name.is_empty() && domain.contains('.'));

    word.contains("//") || word.contains("www.") || word.contains("mailto:") || is_email
}
