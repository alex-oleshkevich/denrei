use laravel::testing::prelude::*;

// The local owner exists once, however many requests find it missing.
// GIVEN none mode and an empty database
// WHEN two requests hit /api/me at once
// THEN both see the same owner, with no workspaces, and one users row exists
#[laravel::test]
async fn two_first_requests_create_one_local_owner(app: Application) {
    let (first, second) = tokio::join!(app.get("/api/me"), app.get("/api/me"));

    let first = first.assert_ok().json();
    let second = second.assert_ok().json();

    assert_eq!(first, second);
    assert_eq!(first["email"], "owner@localhost");
    assert_eq!(first["name"], "Owner");
    assert_eq!(first["workspaces"], json!([]));
    assert!(first["user_id"].is_string());
    app.assert_database_count("users", 1).await;
}

// M1: no other site may read the owner's data from a browser.
// GIVEN none mode, where /api/me answers without a login
// WHEN a page on another origin asks for /api/me
// THEN the reply allows no origin to read it
#[laravel::test]
async fn another_origin_may_not_read_me(app: Application) {
    let response = app.get("/api/me").header("Origin", "https://evil.test").await;

    response.assert_ok();
    assert_eq!(response.header("access-control-allow-origin"), None);
}
