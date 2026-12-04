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
