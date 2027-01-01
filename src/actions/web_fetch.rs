use std::time::Duration;

use denrei_client::Response;
use denrei_client::guarded::{check_url, guarded_client};
use serde_json::{Value, json};

const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_REDIRECTS: usize = 3;
const MAX_ADDRESS_BYTES: usize = 2048;
const MAX_DOWNLOAD_BYTES: usize = 2 * 1024 * 1024;
// Small enough that the escaped tool result fits the assistant's tool result limit.
const MAX_TEXT_BYTES: usize = 60 * 1024;
const UNREADABLE: &str = "The page could not be read.";

pub fn tool() -> Value {
    json!({"type":"function","function":{
        "name":"web_fetch",
        "description":"Read a public web page by its https address and get its text.",
        "parameters":{"type":"object","properties":{"url":{"type":"string"}},"required":["url"],"additionalProperties":false},
    }})
}

pub async fn call(arguments: &Value, prompt: &str) -> Value {
    let address = arguments["url"].as_str().unwrap_or_default();
    if !prompt.split_whitespace().any(|word| word == address) {
        return json!({ "error": "Ask the person to provide the address in their message." });
    }

    // The model picks the address, so private ones stay refused even where an operator allows them for MCP servers.
    match fetch(address, false).await {
        Ok(text) => json!({ "text": text }),
        Err(error) => json!({ "error": error }),
    }
}

pub async fn fetch(address: &str, allow_private_urls: bool) -> Result<String, &'static str> {
    let client = guarded_client(allow_private_urls).map_err(|_| UNREADABLE)?;
    let mut address = address.to_owned();
    for _ in 0..=MAX_REDIRECTS {
        if address.len() > MAX_ADDRESS_BYTES {
            return Err("The address is too long.");
        }
        check_url(&address, allow_private_urls).map_err(|_| "Only public https addresses can be read.")?;
        let response = client
            .get(&address)
            .header("user-agent", "denrei")
            .timeout(TIMEOUT)
            .send()
            .await
            .map_err(|_| UNREADABLE)?;
        if response.status().is_redirection() {
            address = response
                .headers()
                .get("location")
                .and_then(|location| location.to_str().ok())
                .and_then(|location| response.url().join(location).ok())
                .ok_or(UNREADABLE)?
                .to_string();
            continue;
        }
        if !response.status().is_success() {
            return Err("The server did not return the page.");
        }

        return page_text(response).await;
    }

    Err("The page redirects too many times.")
}

async fn page_text(mut response: Response) -> Result<String, &'static str> {
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let is_text = content_type.starts_with("text/") || content_type.ends_with("json") || content_type.ends_with("xml");
    if !is_text && !content_type.contains("html") {
        return Err("Only text pages can be read.");
    }

    let mut body = Vec::new();
    while body.len() < MAX_DOWNLOAD_BYTES
        && let Some(chunk) = response.chunk().await.map_err(|_| UNREADABLE)?
    {
        body.extend_from_slice(&chunk);
    }
    body.truncate(MAX_DOWNLOAD_BYTES);

    let body = String::from_utf8_lossy(&body);
    let mut text = if content_type.contains("html") {
        html_text(&body)
    } else {
        body.into_owned()
    };
    text.truncate(text.floor_char_boundary(MAX_TEXT_BYTES));

    Ok(text)
}

/// Drops comments, scripts, styles and tags, then tidies the whitespace.
fn html_text(html: &str) -> String {
    // ASCII lowercase keeps every byte position.
    let lower = html.to_ascii_lowercase();
    let mut text = String::new();
    let mut at = 0;
    while let Some(open) = lower[at..].find('<').map(|found| at + found) {
        text.push_str(&html[at..open]);
        text.push(' ');
        let close = [("<!--", "-->"), ("<script", "</script>"), ("<style", "</style>")]
            .into_iter()
            .find(|(start, _)| lower[open..].starts_with(start))
            .map_or(">", |(_, end)| end);
        at = lower[open..]
            .find(close)
            .map_or(lower.len(), |found| open + found + close.len());
    }
    text.push_str(&html[at..]);

    let lines: Vec<String> = text
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect();

    // The ampersand goes last, so that "&amp;lt;" stays "&lt;".
    [
        ("&nbsp;", " "),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&amp;", "&"),
    ]
    .into_iter()
    .fold(lines.join("\n"), |text, (entity, character)| {
        text.replace(entity, character)
    })
}
