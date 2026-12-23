#[expect(dead_code, reason = "shared roster helpers are used by other test files")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "shared HTTP helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use http::a_project;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace};

// GIVEN a project app called Web
// WHEN a member tries to create WEB, then records v2 twice and backdates v1
// THEN the duplicate name is refused, v2 stays live, and the history contains two rows with the actor
#[laravel::test]
async fn app_names_and_live_versions(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let project = a_project(&app, "acme", &owner, "WEB").await;
    let project_id = project["project_id"].as_str().expect("project id");
    let path = format!("/api/workspaces/acme/projects/{project_id}/apps");
    let row = app
        .post(&path)
        .json(json!({ "name": "Web" }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let app_id = row["app_id"].as_str().expect("app id");
    let history = format!("{path}/{app_id}/versions");
    assert!(row["live_version"].is_null());

    app.post(&path)
        .json(json!({ "name": "WEB" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
    app.post(&history)
        .json(json!({ "version": "v3", "released_on": "2099-01-01" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["released_on"]);
    for input in [
        json!({ "version": "v2" }),
        json!({ "version": "v2" }),
        json!({ "version": "v1", "released_on": "2000-01-01" }),
    ] {
        let changed = app
            .post(&history)
            .json(input)
            .acting_as(&owner)
            .await
            .assert_ok()
            .json();
        assert_eq!(changed["live_version"], "v2");
    }

    let versions = app.get(&history).acting_as(&owner).await.assert_ok().json();
    let versions = versions.as_array().expect("version history");
    assert_eq!(versions.len(), 2);
    assert_eq!(versions[0]["version"], "v2");
    assert_eq!(versions[1]["version"], "v1");
    assert_eq!(versions[0]["actor_id"], owner.id.to_string());
}
