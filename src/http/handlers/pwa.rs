use flate2::Crc;
use laravel::prelude::*;
use serde_json::json;

use crate::http::handlers::spa;
use crate::http::handlers::workspaces::SlugParam;

const NAME_MAX_CHARS: usize = 100;
const HUES: u32 = 360;
const TILE_SATURATION: u32 = 55;
const TILE_LIGHTNESS: u32 = 38;
const LAST_SHADE: u32 = 15;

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

#[laravel::query]
pub struct TouchIconQuery {
    #[default]
    name: String,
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
    let letter = tile_letter(&name);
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
        "theme_color": "#fefefe",
        "launch_handler": { "client_mode": "focus-existing" },
        "icons": [
            { "src": icon, "type": "image/svg+xml", "sizes": "any" },
            { "src": format!("{icon}&maskable=true"), "type": "image/svg+xml", "sizes": "any", "purpose": "maskable" },
        ],
        "screenshots": [
            { "src": "/vendor/app/screenshots/desktop.png", "type": "image/png", "sizes": "1280x800", "form_factor": "wide", "label": "Issues of a project" },
            { "src": "/vendor/app/screenshots/phone.png", "type": "image/png", "sizes": "750x1520", "form_factor": "narrow", "label": "Issues of a project" },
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
    let hue = tile_hue(&slug);
    // The system cuts a maskable icon to its own shape, so it has square corners and a smaller letter.
    let (radius, font_size) = if query.maskable { (0, 240) } else { (112, 304) };

    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="{radius}" fill="hsl({hue} {TILE_SATURATION}% {TILE_LIGHTNESS}%)"/><text x="256" y="256" dy=".36em" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="{font_size}" font-weight="600" fill="#fff">{letter}</text></svg>"##
    );

    svg.with_header("content-type", "image/svg+xml").into_response()
}

/// The same tile as a PNG, for iOS. A letter without a file gets the Denrei icon.
pub async fn touch_icon(
    Params(SlugParam(slug)): Params<SlugParam>,
    Query(query): Query<TouchIconQuery>,
) -> laravel::Result<Response> {
    let file = format!("{}.png", tile_letter(&query.name).to_ascii_uppercase());
    let png = match laravel::embed!("resources/touch-icons").get(&file) {
        Some(letter) => color_tile(letter, tile_hue(&slug)),
        None => spa::files()
            .get("apple-touch-icon.png")
            .ok_or_else(|| laravel::abort(404))?
            .to_vec(),
    };

    Ok(png.with_header("content-type", "image/png").into_response())
}

/// The files are drawn in 16 shades from black to white, and all have their palette at the same place: 4 bytes of name, 16 colors, 4 bytes of checksum.
fn color_tile(letter: &[u8], hue: u32) -> Vec<u8> {
    let mut png = letter.to_vec();
    let background = tile_rgb(hue);

    for (shade, color) in (0..=LAST_SHADE).zip(png[41..89].as_chunks_mut::<3>().0) {
        for (byte, channel) in color.iter_mut().zip(background) {
            *byte = (channel + (255.0 - channel) * f64::from(shade) / f64::from(LAST_SHADE)).round() as u8;
        }
    }

    let mut checksum = Crc::new();
    checksum.update(&png[37..89]);
    png[89..93].copy_from_slice(&checksum.sum().to_be_bytes());
    png
}

fn tile_letter(name: &str) -> char {
    name.chars()
        .find(|character| character.is_alphanumeric())
        .unwrap_or('D')
}

fn tile_hue(slug: &str) -> u32 {
    slug.bytes()
        .fold(0_u32, |hash, byte| hash.wrapping_mul(31).wrapping_add(byte.into()))
        % HUES
}

/// The CSS formula of `hsl()`, for a lightness below one half.
fn tile_rgb(hue: u32) -> [f64; 3] {
    let lightness = f64::from(TILE_LIGHTNESS) / 100.0;
    let range = lightness * f64::from(TILE_SATURATION) / 100.0;

    [0.0, 8.0, 4.0].map(|offset| {
        let step = (offset + f64::from(hue) / 30.0) % 12.0;
        (lightness - range * (step - 3.0).min(9.0 - step).clamp(-1.0, 1.0)) * 255.0
    })
}
