use laravel::http::Method;
use laravel::testing::prelude::*;

// GIVEN the SPA is served by the fallback
// WHEN a write, a missing asset, an unknown API path and the health check are requested
// THEN the write is refused, the asset is a plain 404, the API path is a JSON 404 and /up is 200
#[laravel::test]
async fn the_fallback_serves_only_pages(app: Application) {
    app.post("/").await.assert_status(404);
    app.get("/vendor/app/nope.js").await.assert_status(404);
    app.get("/api/nope")
        .await
        .assert_status(404)
        .assert_json(json!({ "message": "Not Found" }));
    app.get("/up").await.assert_ok();
}

// GIVEN the middleware that caches Vite's hashed assets
// WHEN a missing asset under /vendor/app/assets is requested
// THEN it is a 404 that is not marked immutable
#[laravel::test]
async fn a_missing_hashed_asset_is_not_cached_as_immutable(app: Application) {
    let response = app.get("/vendor/app/assets/missing-abc123.js").await;

    response.assert_status(404);
    assert!(
        response
            .header("cache-control")
            .is_none_or(|value| !value.contains("immutable"))
    );
}

// D2: HEAD answers like GET, as monitors and link checkers expect.
// GIVEN the SPA is served by the fallback
// WHEN HEAD / is requested
// THEN the reply is 200
#[laravel::test]
async fn head_on_a_page_answers_like_get(app: Application) {
    app.request(Method::HEAD, "/").await.assert_ok();
}

// GIVEN the API has no route for a path, or for a method on a known path
// WHEN an unknown API path is read and /api/version is posted to
// THEN the unknown path is a JSON 404 that starts no session, and the post is a JSON 405
#[laravel::test]
async fn unknown_api_requests_get_json_errors_and_no_session(app: Application) {
    let unknown = app.get("/api/nope").await;
    unknown
        .assert_status(404)
        .assert_json(json!({ "message": "Not Found" }));
    unknown.assert_header_missing("set-cookie");

    app.post("/api/version")
        .await
        .assert_status(405)
        .assert_json(json!({ "message": "Method Not Allowed" }));
}

// GIVEN the SPA is served by the fallback
// WHEN an unknown page is read and then posted to
// THEN the read is 200 with the SPA index, and the post is 404
#[laravel::test]
async fn an_unknown_page_serves_the_index_and_refuses_writes(app: Application) {
    app.get("/some/page").await.assert_ok().assert_see("<html");
    app.post("/some/page").await.assert_status(404);
}

// GIVEN every response carries the browser security headers
// WHEN a page is requested
// THEN HSTS, Referrer-Policy and Permissions-Policy are set
#[laravel::test]
async fn responses_carry_browser_security_headers(app: Application) {
    let response = app.get("/api/nope").await;

    assert_eq!(
        response.header("strict-transport-security"),
        Some("max-age=31536000; includeSubDomains")
    );
    assert_eq!(
        response.header("referrer-policy"),
        Some("strict-origin-when-cross-origin")
    );
    assert_eq!(
        response.header("permissions-policy"),
        Some("camera=(), microphone=(), geolocation=()")
    );
}

// GIVEN an API route that accepts only POST
// WHEN it is requested with GET, and with a body over the upload limit
// THEN each reply is a JSON error, not an HTML page
#[laravel::test]
async fn api_method_and_size_errors_are_json(app: Application) {
    app.get("/api/workspaces/acme/uploads")
        .await
        .assert_status(405)
        .assert_json(json!({ "message": "Method Not Allowed" }));
    app.post("/api/workspaces/acme/uploads")
        .body("x".repeat(40_000_000))
        .await
        .assert_status(413)
        .assert_json(json!({ "message": "Payload Too Large" }));
}
