use crate::common::roster;

use crate::common::http;

use app::models::{AiProvider, User, UserKind};
use http::app_in_password_mode;
use laravel::model::create;
use laravel::str::Uuid;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, an_agent, join, last_sync_id};

fn agents_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/agents")
}

#[laravel::test]
async fn only_workspace_managers_can_configure_an_assistant_with_a_local_provider(app: Application) {
    let owner = a_user("owner@example.com").await;
    let member = a_user("member@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    a_workspace(&owner, "beta").await;

    let providers = "/api/workspaces/acme/ai-providers";
    let input = json!({"name":"OpenAI", "kind":"openai", "api_key":"test-key"});
    app.post(providers)
        .json(input.clone())
        .acting_as(&member)
        .await
        .assert_forbidden();
    let provider = app
        .post(providers)
        .json(input)
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    assert!(provider.get("api_key").is_none() && provider.get("encrypted_api_key").is_none());
    let id = provider["provider_id"].as_str().expect("provider id");
    let assistant = json!({"name":"Planner","provider_id":id,"model":"test-model"});
    app.post(agents_url("beta"))
        .json(assistant.clone())
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["provider_id"]);
    app.post(agents_url("acme"))
        .json(assistant.clone())
        .acting_as(&member)
        .await
        .assert_forbidden();
    let agent = app
        .post(agents_url("acme"))
        .json(assistant)
        .acting_as(&owner)
        .await
        .assert_created()
        .json();

    let agent_id = agent["user_id"].as_str().expect("agent id");
    let settings = format!("/api/workspaces/acme/agents/{agent_id}/settings");
    app.put(&settings)
        .json(json!({}))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["provider_id"]);
    app.put(&settings)
        .json(json!({"provider_id":id,"model":"new-model","can_read_code":true,"code_provider_id":id}))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get("/api/workspaces/acme/agent-settings")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.model", "new-model")
        .assert_json_path("0.can_read_code", true);
    app.delete(format!("{providers}/{id}"))
        .acting_as(&owner)
        .await
        .assert_status(409);

    let provider_url = format!("{providers}/{id}");
    let replacement = json!({"name":"OpenAI", "api_key":"replacement"});
    app.patch(&provider_url)
        .json(replacement.clone())
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.patch(format!("/api/workspaces/beta/ai-providers/{id}"))
        .json(replacement.clone())
        .acting_as(&owner)
        .await
        .assert_not_found();
    app.patch(&provider_url)
        .json(replacement)
        .acting_as(&owner)
        .await
        .assert_no_content();
    let saved = AiProvider::find_or_fail(Uuid::parse_str(id).expect("a provider id"))
        .await
        .expect("a provider");
    assert_eq!(saved.encrypted_api_key.as_str(), "replacement");

    app.delete(format!("/api/workspaces/acme/agents/{agent_id}"))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.delete(format!("{providers}/{id}"))
        .acting_as(&owner)
        .await
        .assert_no_content();
}

// GIVEN an assistant that may read code
// WHEN the owner changes its effort, then its provider, both without naming a recipient
// THEN the effort is saved with the access
// AND the access does not move to the other provider
#[laravel::test]
async fn code_access_stays_with_its_provider(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let providers = "/api/workspaces/acme/ai-providers";
    let mut ids = Vec::new();
    for (name, kind) in [("OpenAI", "openai"), ("Claude", "anthropic")] {
        let provider = app
            .post(providers)
            .json(json!({"name":name, "kind":kind, "api_key":"test-key"}))
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        ids.push(provider["provider_id"].clone());
    }
    let agent = app
        .post(agents_url("acme"))
        .json(json!({"name":"Planner", "provider_id":ids[0], "model":"test-model", "can_read_code":true, "code_provider_id":ids[0]}))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let agent_id = agent["user_id"].as_str().expect("agent id");
    let settings = format!("/api/workspaces/acme/agents/{agent_id}/settings");

    app.put(&settings)
        .json(json!({"provider_id":ids[0], "model":"test-model", "effort":"low", "can_read_code":true}))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get("/api/workspaces/acme/agent-settings")
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.effort", "low")
        .assert_json_path("0.can_read_code", true);
    app.put(&settings)
        .json(json!({"provider_id":ids[1], "model":"test-model", "can_read_code":true}))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["can_read_code"]);
}

// A saved API key and code consent never follow a new base URL.
// GIVEN a compatible provider with a saved key and an assistant that may read code
// WHEN the owner changes its base URL without a key
// THEN the reply names the api_key field and the URL stays
// AND a new name with a new key keeps the consent
// AND a new base URL with a key is saved and ends the consent
// AND consent given for the old address cannot be saved again
#[laravel::test]
async fn a_new_base_url_needs_a_new_key(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let providers = "/api/workspaces/acme/ai-providers";
    let provider = app
        .post(providers)
        .json(json!({"name":"Local", "kind":"openai_compatible", "base_url":"https://llm.example.com/v1", "api_key":"test-key"}))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let id = provider["provider_id"].as_str().expect("provider id");
    let provider_url = format!("{providers}/{id}");
    let agent = app
        .post("/api/workspaces/acme/agents")
        .json(json!({"name":"Planner", "provider_id":id, "model":"test-model", "can_read_code":true, "code_provider_id":id, "code_base_url":"https://llm.example.com/v1"}))
        .acting_as(&owner)
        .await
        .assert_created()
        .json();
    let stale = json!({"provider_id":id, "model":"test-model", "can_read_code":true, "code_provider_id":id, "code_base_url":"https://llm.example.com/v1"});
    let settings = "/api/workspaces/acme/agent-settings";

    app.patch(&provider_url)
        .json(json!({"name":"Renamed", "base_url":"https://llm.example.com/v1", "api_key":"rotated-key"}))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(settings)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.can_read_code", true);

    app.patch(&provider_url)
        .json(json!({"name":"Local", "base_url":"https://other.example.com/v1"}))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["api_key"]);
    app.get(providers)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.base_url", "https://llm.example.com/v1");
    app.patch(&provider_url)
        .json(json!({"name":"Local", "base_url":"https://other.example.com/v1", "api_key":"other-key"}))
        .acting_as(&owner)
        .await
        .assert_no_content();
    app.get(settings)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("0.can_read_code", false);

    let agent_id = agent["user_id"].as_str().expect("agent id");
    app.put(format!("/api/workspaces/acme/agents/{agent_id}/settings"))
        .json(stale)
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["can_read_code"]);
}

// GIVEN an agent in "acme"
// WHEN a member, an outsider and then an admin remove it
// THEN only the admin succeeds: the agent is no longer a member and its user row stays
#[laravel::test]
async fn an_admin_removes_an_agent(app: Application) {
    let (owner, member, outsider) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("out@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    a_workspace(&outsider, "beta").await;
    let agent_id = an_agent(&workspace, "Builder").await.id;
    let url = format!("{}/{agent_id}", agents_url("acme"));

    app.delete(&url).acting_as(&member).await.assert_forbidden();
    app.delete(&url).acting_as(&outsider).await.assert_not_found();
    app.delete(&url).acting_as(&owner).await.assert_ok();

    app.assert_database_has("users", json!({ "id": agent_id, "name": "Builder" }))
        .await;
    app.delete(&url).acting_as(&owner).await.assert_not_found();
}

// AC-15
// GIVEN password mode and an agent that somehow has a password
// WHEN someone logs in with its email and that password
// THEN it is 422 and no session starts
#[laravel::test(app = app_in_password_mode)]
async fn an_agent_cannot_sign_in_by_password(app: Application) {
    create!(User {
        name: "Builder",
        email: "agent-1@agents.invalid",
        kind: UserKind::Agent,
        password: "correct-horse-battery",
    })
    .await
    .expect("an agent");

    app.post("/api/login")
        .json(json!({ "email": "agent-1@agents.invalid", "password": "correct-horse-battery" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
}

// AC-11
// GIVEN an active human member of "acme"
// WHEN they POST an agent named "Builder"
// THEN it is 201 with the user id, name and sync id; the agent is a member with an agents.invalid email; the workspace sync id rose by 1
#[laravel::test]
async fn a_member_adds_an_agent(app: Application) {
    let (owner, member) = (a_user("owner@example.com").await, a_user("member@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post(agents_url("acme"))
        .json(json!({ "name": "  Builder  " }))
        .acting_as(&member)
        .await
        .assert_created()
        .assert_json_path("name", "Builder")
        .json();

    let agent_id = reply["user_id"].as_str().expect("a user id");
    let agent = User::first_where(User::id.eq(agent_id.parse::<Uuid>().expect("a uuid")))
        .await
        .expect("a query")
        .expect("an agent");
    assert_eq!(agent.kind, UserKind::Agent);
    assert!(agent.email.starts_with("agent-") && agent.email.ends_with("@agents.invalid"));
    app.assert_database_has(
        "workspace_members",
        json!({ "user_id": agent_id, "workspace_id": workspace.id, "role": "member", "removed_at": null }),
    )
    .await;
    assert_eq!(reply["sync_id"], last_sync_id(&workspace).await);
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
}

// AC-12
// GIVEN "acme" has 50 active agents
// WHEN a member adds another
// THEN it is 422 on name and the workspace still has 50 agents
#[laravel::test]
async fn a_workspace_holds_at_most_50_agents(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    for number in 0..50 {
        an_agent(&workspace, &format!("Agent{number}")).await;
    }

    let reply = app
        .post(agents_url("acme"))
        .json(json!({ "name": "One too many" }))
        .acting_as(&owner)
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"])
        .json();

    assert!(reply.to_string().contains("A workspace has at most 50 agents."));
    app.assert_database_count("users", 52).await;
}

// AC-13
// GIVEN a member of "acme"
// WHEN they POST the name "", "   " or 65 characters
// THEN each is 422 on name and no agent user exists
#[laravel::test]
async fn an_invalid_agent_name_creates_nothing(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;

    for name in [String::new(), "   ".to_string(), "a".repeat(65)] {
        app.post(agents_url("acme"))
            .json(json!({ "name": name }))
            .acting_as(&owner)
            .await
            .assert_unprocessable()
            .assert_invalid(&["name"]);
    }

    app.assert_database_count("users", 2).await;
}

// AC-14
// GIVEN an agent in "acme" and an outsider
// WHEN the agent and then the outsider POST a new agent
// THEN the agent gets 403 and the outsider 404
#[laravel::test]
async fn only_a_human_member_adds_an_agent(app: Application) {
    let (owner, outsider) = (a_user("owner@example.com").await, a_user("out@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&outsider, "beta").await;
    let builder = an_agent(&workspace, "Builder").await;

    app.post(agents_url("acme"))
        .json(json!({ "name": "Other" }))
        .acting_as(&builder)
        .await
        .assert_forbidden();
    app.post(agents_url("acme"))
        .json(json!({ "name": "Other" }))
        .acting_as(&outsider)
        .await
        .assert_not_found();
}
