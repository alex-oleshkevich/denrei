#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;

use http::{a_workspace_with_member, an_api_key};
use laravel::str::uuid;
use laravel::testing::prelude::*;

const OVER_LIMIT_IDS: usize = 201;

fn too_many_ids_url() -> String {
    let ids: Vec<String> = (0..OVER_LIMIT_IDS).map(|_| uuid().to_string()).collect();
    format!("/api/workspaces/acme/link-targets?ids={}", ids.join(","))
}

// A rejected API request answers in JSON and never flashes its input into the session cookie.
// GIVEN a member with an API key
// WHEN the key asks for 201 link targets, with and without an Accept header
// THEN both replies are 422 with the errors as JSON on ids
#[laravel::test]
async fn a_rejected_api_request_answers_in_json_without_flashing_old_input(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let token = an_api_key(&app, &member, "read").await;

    for accept in [Some("application/json"), None] {
        let mut request = app.get(too_many_ids_url()).token(&token);
        if let Some(accept) = accept {
            request = request.header("accept", accept);
        }

        request.await.assert_unprocessable().assert_invalid(&["ids"]);
    }
}

// An API request's URL never lands in the session, where a long query string would overflow the cookie.
// GIVEN a member with an API key
// WHEN the key asks for 201 link targets
// THEN the session holds no previous URL
#[laravel::test]
async fn an_api_request_does_not_store_its_url_in_the_session(app: Application) {
    let (_, member) = a_workspace_with_member().await;
    let token = an_api_key(&app, &member, "read").await;

    app.get(too_many_ids_url())
        .header("accept", "application/json")
        .token(&token)
        .await
        .assert_session_missing("_previous.url");
}
