#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

#[expect(dead_code, reason = "the shared mcp helpers are used by other test files")]
#[path = "common/mcp.rs"]
mod mcp;

use std::fs;

use app::actions::oauth::app_url;
use app::http::agent_skill::{DESCRIPTION, FILES};
use http::an_api_key;
use laravel::testing::prelude::*;
use mcp::{LEGACY_VERSION, STATELESS_VERSION, rpc};
use rmcp::model::sha256_digest;
use roster::{a_user, a_workspace};
use serde_json::Value;

const SKILL_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/resources/agent-skill/denrei");
const SKILL_URI: &str = "skill://denrei/SKILL.md";
const MAX_INSTRUCTIONS: usize = 4096;
const MAX_FIRST_PARAGRAPH: usize = 512;
const SKILLS_EXTENSION: &str = "io.modelcontextprotocol/skills";

async fn initialize(app: &Application, token: &str) -> Value {
    rpc(
        app,
        token,
        LEGACY_VERSION,
        "initialize",
        json!({ "protocolVersion": LEGACY_VERSION, "capabilities": {}, "clientInfo": { "name": "test", "version": "1.0.0" } }),
    )
    .await
}

async fn skills_list(app: &Application, token: &str) -> Value {
    rpc(app, token, STATELESS_VERSION, "skills/list", json!({})).await
}

// GIVEN a write key and SKILL.md on disk
// WHEN a 2025-11-25 client initializes
// THEN the instructions open with the SKILL.md opening, end with the guide line, and fit the limits, and the capabilities list resources and skills
#[laravel::test]
async fn initialize_carries_the_instructions_and_capabilities(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    let reply = initialize(&app, &token).await;

    let on_disk = fs::read_to_string(format!("{SKILL_DIR}/SKILL.md")).expect("SKILL.md");
    let opening = on_disk
        .split_once("# Denrei\n\n")
        .and_then(|(_, rest)| rest.split_once("\n\n## Before you act"))
        .map(|(opening, _)| opening)
        .expect("an opening");
    let instructions = reply["result"]["instructions"].as_str().expect("instructions");
    assert!(instructions.starts_with(opening));
    assert!(instructions.ends_with(&format!("{}/.well-known/agent-skills/denrei/SKILL.md.", app_url())));
    assert!(instructions.chars().count() <= MAX_INSTRUCTIONS);
    let first_paragraph = instructions.split("\n\n").next().expect("a paragraph");
    assert!(first_paragraph.chars().count() <= MAX_FIRST_PARAGRAPH);
    let capabilities = &reply["result"]["capabilities"];
    assert!(capabilities["resources"].is_object(), "{capabilities}");
    assert!(
        capabilities["extensions"][SKILLS_EXTENSION].is_object(),
        "{capabilities}"
    );
}

// GIVEN a write key
// WHEN a 2026-07-28 client calls server/discover
// THEN it gets the same instructions as initialize
#[laravel::test]
async fn discover_carries_the_same_instructions(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    let initialized = initialize(&app, &token).await;
    let discovered = rpc(&app, &token, STATELESS_VERSION, "server/discover", json!({})).await;

    assert_eq!(
        discovered["result"]["instructions"],
        initialized["result"]["instructions"]
    );
}

// GIVEN a write key and a read-only key
// WHEN each lists skills
// THEN both get one skill with the six files, their digests and sizes, and the expected frontmatter
#[laravel::test]
async fn skills_list_returns_the_denrei_skill(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let write = an_api_key(&app, &owner, "write").await;
    let read = an_api_key(&app, &owner, "read").await;

    let listed = skills_list(&app, &write).await;
    let read_only = skills_list(&app, &read).await;

    assert_eq!(listed["result"]["skills"], read_only["result"]["skills"]);
    let skills = listed["result"]["skills"].as_array().expect("skills");
    assert_eq!(skills.len(), 1);
    let skill = &skills[0];
    assert_eq!(skill["uri"], SKILL_URI);
    assert_eq!(
        skill["frontmatter"],
        json!({ "name": "denrei", "description": DESCRIPTION, "metadata": { "version": "1.0" } })
    );
    let resources = skill["resources"].as_array().expect("resources");
    assert_eq!(resources.len(), FILES.len());
    for (resource, (path, _)) in resources.iter().zip(FILES) {
        let bytes = fs::read(format!("{SKILL_DIR}/{path}")).expect("a source file");
        assert_eq!(resource["uri"], format!("skill://denrei/{path}"));
        assert_eq!(resource["digest"], sha256_digest(&bytes));
        assert_eq!(resource["size"], bytes.len());
    }
    let on_disk = fs::read_to_string(format!("{SKILL_DIR}/SKILL.md")).expect("SKILL.md");
    assert!(on_disk.contains("metadata:\n  version: \"1.0\""));
}

// GIVEN a write key
// WHEN a client gets the denrei skill and an unknown skill
// THEN the first equals the listed entry and the second fails with -32602
#[laravel::test]
async fn skills_get_returns_the_skill_or_an_error(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    let listed = skills_list(&app, &token).await;
    let found = rpc(
        &app,
        &token,
        STATELESS_VERSION,
        "skills/get",
        json!({ "uri": SKILL_URI }),
    )
    .await;
    let missing = rpc(
        &app,
        &token,
        STATELESS_VERSION,
        "skills/get",
        json!({ "uri": "skill://other/SKILL.md" }),
    )
    .await;

    assert_eq!(found["result"]["skill"], listed["result"]["skills"][0]);
    assert_eq!(missing["error"]["code"], -32602);
    assert_eq!(missing["error"]["message"], "unknown skill skill://other/SKILL.md");
}

// GIVEN a write key
// WHEN a 2025-11-25 client reads each skill file and an unknown file
// THEN each file comes back as markdown text and the unknown one is an error
#[laravel::test]
async fn resources_read_returns_each_file(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let token = an_api_key(&app, &owner, "write").await;

    for (path, text) in FILES {
        let uri = format!("skill://denrei/{path}");
        let reply = rpc(&app, &token, LEGACY_VERSION, "resources/read", json!({ "uri": uri })).await;

        let content = &reply["result"]["contents"][0];
        assert_eq!(content["text"], text);
        assert_eq!(content["mimeType"], "text/markdown");
        assert_eq!(content["uri"], uri);
    }
    let missing = rpc(
        &app,
        &token,
        LEGACY_VERSION,
        "resources/read",
        json!({ "uri": "skill://denrei/nope.md" }),
    )
    .await;

    assert_eq!(missing["error"]["code"], -32002);
}
