use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::spa;
use crate::http::handlers::workspaces::SlugParam;

const NAME_MAX_CHARS: usize = 100;
const HUES: u32 = 360;

#[laravel::query]
pub struct ManifestQuery {
    #[default]
    name: String,
}

#[laravel::query]
pub struct IconQuery {
    #[default]
    letter: String,
    #[default]
    maskable: bool,
}

/// At the root, so that it may control every page.
pub async fn service_worker() -> laravel::Result<Response> {
    let script = spa::files().get("sw.js").ok_or_else(|| laravel::abort(404))?;

    Ok(script
        .with_headers([("content-type", "text/javascript"), ("cache-control", "no-cache")])
        .into_response())
}

/// The browser asks for it without a session, so the page passes the name: looking it up here would tell anyone the names of all workspaces.
pub async fn manifest(Params(SlugParam(slug)): Params<SlugParam>, Query(query): Query<ManifestQuery>) -> Response {
    // Browsers match the scope as a text prefix: without the last slash, `/acme` would also cover `/acme-studio`.
    let home = format!("/{slug}/");
    let name: String = query.name.chars().take(NAME_MAX_CHARS).collect();
    let name = if name.is_empty() { slug.clone() } else { name };
    let letter = name
        .chars()
        .find(|character| character.is_alphanumeric())
        .unwrap_or('D');
    let icon = format!("{home}app-icon.svg?letter={letter}");

    let manifest = json!({
        "id": home,
        "name": name,
        "short_name": name,
        "description": "Issues, pages and agent sessions",
        "start_url": home,
        "scope": home,
        "display": "standalone",
        "background_color": "#f7f8f8",
        "icons": [
            { "src": icon, "type": "image/svg+xml", "sizes": "any" },
            { "src": format!("{icon}&maskable=true"), "type": "image/svg+xml", "sizes": "any", "purpose": "maskable" },
        ],
        "shortcuts": [
            { "name": "New session", "url": format!("{home}sessions/new") },
            { "name": "Sessions", "url": format!("{home}sessions") },
            { "name": "Inbox", "url": format!("{home}inbox") },
            { "name": "Wiki", "url": format!("{home}wiki") },
        ],
    });

    manifest
        .to_string()
        .with_headers([
            ("content-type", "application/manifest+json"),
            ("cache-control", "no-cache"),
        ])
        .into_response()
}

pub async fn icon(Params(SlugParam(slug)): Params<SlugParam>, Query(query): Query<IconQuery>) -> Response {
    // Only a letter or a digit goes into the image, so the address cannot carry markup.
    let letter = query
        .letter
        .chars()
        .next()
        .filter(|character| character.is_alphanumeric())
        .unwrap_or('D')
        .to_uppercase();
    let hue = slug
        .bytes()
        .fold(0_u32, |hash, byte| hash.wrapping_mul(31).wrapping_add(byte.into()))
        % HUES;
    // The system cuts a maskable icon to its own shape, so it has square corners and a smaller letter.
    let (radius, font_size) = if query.maskable { (0, 240) } else { (112, 304) };

    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="{radius}" fill="hsl({hue} 55% 38%)"/><text x="256" y="256" dy=".36em" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="{font_size}" font-weight="600" fill="#fff">{letter}</text></svg>"##
    );

    svg.with_header("content-type", "image/svg+xml").into_response()
}
