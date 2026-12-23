use laravel::testing::prelude::*;

// The app boots on a fresh database and reports healthy.
// GIVEN a fresh Postgres with every migration applied
// WHEN we ask for /up
// THEN the reply is 200
#[laravel::test]
async fn up_returns_200_on_a_migrated_database(app: Application) {
    app.get("/up").await.assert_ok();
}
