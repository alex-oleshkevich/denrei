use std::io::Read;

use app::actions::oauth::app_url;
use app::http::agent_skill::{DESCRIPTION, FILES};
use flate2::read::GzDecoder;
use laravel::testing::prelude::*;
use rmcp::model::sha256_digest;
use tar::{Archive, EntryType};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const SKILL_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/resources/agent-skill/denrei");

async fn download(app: Application, path: &str) -> Vec<u8> {
    app.boot().await.expect("a booted application");
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let address = listener.local_addr().expect("an address");
    laravel::task::spawn(async move { axum::serve(listener, app.into_router()).await });

    let host = app_url().trim_start_matches("http://").to_owned();
    let mut stream = TcpStream::connect(address).await.expect("a connection");
    stream
        .write_all(format!("GET {path} HTTP/1.0\r\nHost: {host}\r\n\r\n").as_bytes())
        .await
        .expect("a request");
    let mut reply = Vec::new();
    stream.read_to_end(&mut reply).await.expect("a reply");

    let body_start = reply
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .expect("headers")
        + 4;
    assert!(reply.starts_with(b"HTTP/1.0 200") || reply.starts_with(b"HTTP/1.1 200"));

    reply.split_off(body_start)
}

fn source(path: &str) -> String {
    std::fs::read_to_string(format!("{SKILL_DIR}/{path}")).unwrap()
}

// The archive holds the skill files and nothing else.
// GIVEN the skill files on disk
// WHEN we download the archive
// THEN it holds the six files at the root, as plain files with the same bytes
#[laravel::test]
async fn the_archive_holds_the_skill_files(app: Application) {
    let body = download(app, "/.well-known/agent-skills/denrei.tar.gz").await;

    let mut archive = Archive::new(GzDecoder::new(body.as_slice()));
    let mut seen = Vec::new();
    for entry in archive.entries().unwrap() {
        let mut entry = entry.unwrap();
        assert_eq!(entry.header().entry_type(), EntryType::Regular);
        assert_eq!(entry.header().mode().unwrap(), 0o644);
        assert_eq!(entry.header().mtime().unwrap(), 0);

        let path = entry.path().unwrap().to_string_lossy().into_owned();
        let mut text = String::new();
        entry.read_to_string(&mut text).unwrap();
        assert_eq!(text, source(&path));
        seen.push(path);
    }

    seen.sort();
    let mut expected: Vec<&str> = FILES.iter().map(|(path, _)| *path).collect();
    expected.sort();
    assert_eq!(seen, expected);
}

// The index points at the archive we serve.
// GIVEN the index and the archive
// WHEN we fetch both
// THEN the index digest is the SHA-256 of the archive bytes
// AND the name and description match the SKILL.md frontmatter
#[laravel::test]
async fn the_index_digest_matches_the_archive(app: Application) {
    let index = app.get("/.well-known/agent-skills/index.json").await;
    index.assert_ok().assert_header("content-type", "application/json");
    app.get("/.well-known/agent-skills/denrei.tar.gz")
        .await
        .assert_ok()
        .assert_header("content-type", "application/gzip");
    let archive = download(app, "/.well-known/agent-skills/denrei.tar.gz").await;

    let skill = &index.json()["skills"][0];
    assert_eq!(skill["digest"], sha256_digest(&archive));
    assert_eq!(skill["url"], "/.well-known/agent-skills/denrei.tar.gz");
    assert_eq!(skill["type"], "archive");
    assert_eq!(skill["name"], "denrei");
    assert_eq!(skill["description"], frontmatter_description());
}

fn frontmatter_description() -> String {
    let text = source("SKILL.md");
    let lines = text
        .lines()
        .skip_while(|line| !line.starts_with("description:"))
        .skip(1)
        .take_while(|line| line.starts_with("  "));
    let folded: Vec<&str> = lines.map(str::trim).collect();
    let description = folded.join(" ");
    assert_eq!(description, DESCRIPTION);
    description
}

// The file list covers the skill folder.
// GIVEN the files under resources/agent-skill/denrei
// WHEN we compare them with FILES
// THEN every file is listed
#[test]
fn files_name_every_file_in_the_folder() {
    let mut on_disk = Vec::new();
    let mut folders = vec![std::path::PathBuf::from(SKILL_DIR)];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
            } else {
                on_disk.push(path.strip_prefix(SKILL_DIR).unwrap().to_string_lossy().into_owned());
            }
        }
    }
    on_disk.sort();

    let mut listed: Vec<&str> = FILES.iter().map(|(path, _)| *path).collect();
    listed.sort();
    assert_eq!(listed, on_disk);
}

// SKILL.md is readable in a browser.
// GIVEN the SKILL.md source file
// WHEN we fetch it
// THEN we get its bytes as text/plain
#[laravel::test]
async fn skill_md_is_served_as_plain_text(app: Application) {
    app.get("/.well-known/agent-skills/denrei/SKILL.md")
        .await
        .assert_ok()
        .assert_header("content-type", "text/plain; charset=utf-8")
        .assert_see(source("SKILL.md").trim());
}

// Unknown well-known names are not the SPA page.
// GIVEN no route for a path under /.well-known/
// WHEN we fetch it
// THEN the reply is 404 with no HTML
#[laravel::test]
async fn unknown_well_known_paths_are_404(app: Application) {
    for path in [
        "/.well-known/agent-skills/nope.json",
        "/.well-known/agent-skills/denrei/references/tools.md",
        "/.well-known/security.txt",
    ] {
        let response = app.get(path).await;
        response.assert_status(404);
        assert!(!response.text().contains("<div id=\"root\""), "{path}");
    }
}
