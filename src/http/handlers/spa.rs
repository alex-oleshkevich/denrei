use laravel::embed::Embedded;
use laravel::http::Method;
use laravel::prelude::*;
use laravel::view::Html;

const INDEX_FILE: &str = "index.html";
const ASSET_PATH_PREFIX: &str = "/vendor/";

pub fn files() -> Embedded {
    laravel::embed!("ui/dist")
}

/// Never cached: it names the hashed assets of one build.
pub async fn show(request: Request) -> laravel::Result<Response> {
    let is_read = matches!(*request.method(), Method::GET | Method::HEAD);

    // A missing asset must stay a 404: answering it with HTML would hide a broken build.
    if !is_read || request.path().starts_with(ASSET_PATH_PREFIX) {
        return Err(laravel::abort(404));
    }

    let index = files().get(INDEX_FILE).ok_or_else(|| laravel::abort(404))?;

    Ok(Html::raw(str::from_utf8(index)?).with_header("cache-control", "no-cache"))
}
