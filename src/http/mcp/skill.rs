use std::sync::OnceLock;

use rmcp::model::{ReadResourceResult, ResourceContents, Skill, SkillFrontmatter, SkillResource, SkillResources};
use serde_json::json;

use crate::actions::oauth::app_url;
use crate::http::agent_skill::{DESCRIPTION, FILES, NAME};

const OPENING_START: &str = "# Denrei\n\n";
const OPENING_END: &str = "\n\n## Before you act";
const MARKDOWN: &str = "text/markdown";
const SKILL_VERSION: &str = "1.0";

pub(super) fn instructions() -> &'static str {
    static INSTRUCTIONS: OnceLock<String> = OnceLock::new();

    INSTRUCTIONS.get_or_init(|| {
        let skill_md = FILES[0].1;
        let opening = skill_md
            .split_once(OPENING_START)
            .and_then(|(_, rest)| rest.split_once(OPENING_END))
            .map_or("", |(opening, _)| opening);

        format!(
            "{opening}\n\nRead the full guide before you write to Denrei: the {NAME} skill, or {}/.well-known/agent-skills/{NAME}/SKILL.md.",
            app_url()
        )
    })
}

pub(super) fn skill_uri() -> String {
    format!("skill://{NAME}/SKILL.md")
}

pub(super) fn skill() -> Skill {
    let files = FILES
        .iter()
        .map(|(path, text)| SkillResource::from_bytes(format!("skill://{NAME}/{path}"), text.as_bytes()))
        .collect();
    let frontmatter =
        SkillFrontmatter::new(NAME, DESCRIPTION).with_field("metadata", json!({ "version": SKILL_VERSION }));

    Skill::new(skill_uri(), frontmatter, SkillResources::Files(files))
}

pub(super) fn read(uri: &str) -> Option<ReadResourceResult> {
    let (_, text) = FILES
        .iter()
        .find(|(path, _)| uri.strip_prefix(&format!("skill://{NAME}/")) == Some(*path))?;

    Some(ReadResourceResult::new(vec![
        ResourceContents::text(*text, uri).with_mime_type(MARKDOWN),
    ]))
}
