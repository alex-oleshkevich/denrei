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
    app.assert_database_count("users", 2).await;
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

// GIVEN a user with workspaces acme and beta, and a write key for acme
// WHEN /api/me is called with that key, and then without a token
// THEN the key sees only acme and the session sees both
// AND the key gets 403 when it turns the agent emails off, and the session can
#[laravel::test]
async fn a_workspace_key_lists_only_its_workspace(app: Application) {
    app.post("/api/workspaces")
        .json(json!({ "name": "Acme", "slug": "acme" }))
        .await
        .assert_created();
    app.post("/api/workspaces")
        .json(json!({ "name": "Beta", "slug": "beta" }))
        .await
        .assert_created();
    let key = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "CI", "scope": "write" }))
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    let scoped = app.get("/api/me").token(&key).await.assert_ok().json();
    let session = app.get("/api/me").await.assert_ok().json();

    assert_eq!(scoped["workspaces"].as_array().map(Vec::len), Some(1));
    assert_eq!(scoped["workspaces"][0]["slug"], "acme");
    assert_eq!(session["workspaces"].as_array().map(Vec::len), Some(2));

    let off = json!({ "email_on_agent_stop": false });
    app.patch("/api/me")
        .token(&key)
        .json(off.clone())
        .await
        .assert_forbidden();
    assert_eq!(session["email_on_agent_stop"], true);
    let changed = app.patch("/api/me").json(off).await.assert_ok().json();
    assert_eq!(changed["email_on_agent_stop"], false);
}
