use app::actions::web_fetch::fetch;
use axum::Router;
use axum::response::{Html, Redirect};
use axum::routing::get;
use laravel::testing::prelude::*;
use tokio::net::TcpListener;

use crate::common::http::app_allowing_private_urls;

// GIVEN a page with a script and a style, behind a redirect
// WHEN its address is fetched
// THEN the result is its text without tags, script or style
#[laravel::test(app = app_allowing_private_urls)]
async fn a_web_page_is_read_as_text(_app: Application) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a listener");
    let base = format!("http://{}", listener.local_addr().expect("an address"));
    let server = Router::new()
        .route("/old", get(|| async { Redirect::permanent("/new") }))
        .route(
            "/new",
            get(|| async {
                Html(
                    "<html><style>p{color:red}</style><body>\n<h1>Release notes</h1>\n<SCRIPT>steal()</SCRIPT>\n<p>Fish &amp; chips</p></body></html>",
                )
            }),
        );
    tokio::spawn(async move { axum::serve(listener, server).await });

    let text = fetch(&format!("{base}/old"), true).await.expect("a page");

    assert_eq!(text, "Release notes\nFish & chips");
}
