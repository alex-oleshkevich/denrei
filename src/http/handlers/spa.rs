use laravel::embed::Embedded;
use laravel::prelude::*;
use laravel::view::Html;

const INDEX_FILE: &str = "index.html";
const NOT_FOUND_PATH_PREFIXES: [&str; 2] = ["/vendor/", "/.well-known/"];

pub fn files() -> Embedded {
    laravel::embed!("ui/dist")
}

/// Never cached: it names the hashed assets of one build.
pub async fn show(request: Request) -> laravel::Result<Response> {
    // A missing asset or well-known file must stay a 404: answering it with HTML would hide a broken build.
    if NOT_FOUND_PATH_PREFIXES
        .iter()
        .any(|prefix| request.path().starts_with(prefix))
    {
        return Err(laravel::abort(404));
    }

    let index = files().get(INDEX_FILE).ok_or_else(|| laravel::abort(404))?;

    Ok(Html::raw(str::from_utf8(index)?).with_header("cache-control", "no-cache"))
}
