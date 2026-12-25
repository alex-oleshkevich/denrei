use laravel::testing::prelude::*;

// GIVEN two workspaces on one address, one slug the start of the other
// WHEN their manifests are requested without a session
// THEN each is its own app: the id, start and scope end in a slash, and only the name in the request is shown
#[laravel::test]
async fn every_workspace_has_its_own_manifest(app: Application) {
    let acme = app.get("/acme/manifest.webmanifest?name=Acme").await;
    acme.assert_ok()
        .assert_header("content-type", "application/manifest+json")
        .assert_json(json!({ "id": "/acme/", "start_url": "/acme/", "scope": "/acme/", "name": "Acme" }));

    app.get("/acme-studio/manifest.webmanifest")
        .await
        .assert_ok()
        .assert_json(json!({ "id": "/acme-studio/", "scope": "/acme-studio/", "name": "acme-studio" }));
}

// GIVEN the icon address is open to anyone
// WHEN markup is sent as the letter
// THEN the image does not contain it
#[laravel::test]
async fn an_icon_never_carries_markup(app: Application) {
    let icon = app.get("/acme/app-icon.svg?letter=%3Cscript%3E").await;

    icon.assert_ok()
        .assert_header("content-type", "image/svg+xml")
        .assert_dont_see("script");
}
