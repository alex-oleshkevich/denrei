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
