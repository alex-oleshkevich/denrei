use std::sync::OnceLock;

use flate2::Compression;
use flate2::write::GzEncoder;
use laravel::prelude::*;
use rmcp::model::sha256_digest;
use serde_json::json;
use tar::{Builder, Header};

pub const NAME: &str = "denrei";
pub const DESCRIPTION: &str = "Rules and MCP tool workflow for Denrei issues, epics, releases, pages, comments and acceptance criteria. Invoke whenever a task involves Denrei, tickets assigned to you, work assigned to me, closing an issue, or a postmortem. Also covers an issue key such as ABC-12, a Denrei link, blockers, handoffs, sub-issues, ADRs, runbooks and project memory.";
pub const PLANNING_GUIDE: &str = include_str!("../../resources/agent-skill/denrei/references/planning.md");
pub const FILES: [(&str, &str); 9] = [
    ("SKILL.md", include_str!("../../resources/agent-skill/denrei/SKILL.md")),
    (
        "references/comments.md",
        include_str!("../../resources/agent-skill/denrei/references/comments.md"),
    ),
    (
        "references/deployments.md",
        include_str!("../../resources/agent-skill/denrei/references/deployments.md"),
    ),
    (
        "references/issues-and-epics.md",
        include_str!("../../resources/agent-skill/denrei/references/issues-and-epics.md"),
    ),
    (
        "references/pages.md",
        include_str!("../../resources/agent-skill/denrei/references/pages.md"),
    ),
    ("references/planning.md", PLANNING_GUIDE),
    (
        "references/releases.md",
        include_str!("../../resources/agent-skill/denrei/references/releases.md"),
    ),
    (
        "references/style.md",
        include_str!("../../resources/agent-skill/denrei/references/style.md"),
    ),
    (
        "references/tools.md",
        include_str!("../../resources/agent-skill/denrei/references/tools.md"),
    ),
];

const FILE_MODE: u32 = 0o644;

struct Packed {
    bytes: Vec<u8>,
    digest: String,
}

pub async fn index() -> Response {
    Json(json!({
        "$schema": "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        "skills": [{
            "name": NAME,
            "type": "archive",
            "description": DESCRIPTION,
            "url": format!("/.well-known/agent-skills/{NAME}.tar.gz"),
            "digest": packed().digest,
        }],
    }))
    .with_header("cache-control", "no-cache")
    .into_response()
}

pub async fn archive() -> Response {
    packed()
        .bytes
        .as_slice()
        .with_headers([("content-type", "application/gzip"), ("cache-control", "no-cache")])
        .into_response()
}

pub async fn file(request: Request) -> laravel::Result<Response> {
    let (_, text) = FILES
        .iter()
        .find(|(path, _)| request.path().strip_prefix("/.well-known/agent-skills/denrei/") == Some(*path))
        .ok_or_else(|| laravel::abort(404))?;

    Ok(text
        .with_headers([
            ("content-type", "text/plain; charset=utf-8"),
            ("cache-control", "no-cache"),
        ])
        .into_response())
}

// Built once: the CLI hashes the exact bytes it downloads, so a second gzip would change the digest.
#[expect(clippy::expect_used, reason = "writes go to a Vec in memory and cannot fail")]
fn packed() -> &'static Packed {
    static PACKED: OnceLock<Packed> = OnceLock::new();

    PACKED.get_or_init(|| {
        let mut tar = Builder::new(Vec::new());

        for (path, text) in FILES {
            let mut header = Header::new_ustar();
            header.set_size(text.len() as u64);
            header.set_mode(FILE_MODE);
            header.set_mtime(0);
            tar.append_data(&mut header, path, text.as_bytes())
                .expect("in-memory write");
        }

        let tar = tar.into_inner().expect("in-memory write");
        let mut gzip = GzEncoder::new(Vec::new(), Compression::default());
        std::io::Write::write_all(&mut gzip, &tar).expect("in-memory write");
        let bytes = gzip.finish().expect("in-memory write");

        Packed {
            digest: sha256_digest(&bytes),
            bytes,
        }
    })
}
