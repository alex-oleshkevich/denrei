use laravel::auth::Authenticate;
use laravel::http::middleware::{LimitUploads, PreventRequestForgery, Throttle, ValidateSignature};
use laravel::prelude::*;
use laravel::rate_limit::Limit;

use crate::actions::files::{UPLOADS_PER_DAY, UPLOADS_PER_MINUTE};
use crate::config::auth::{Auth, AuthMode};
use crate::http::guards::AppGuard;
use crate::http::handlers::{
    activity, agent_sessions, agents, comment_reactions, comments, config, connections, criteria, epic_activity,
    epic_comments, epic_pages, epics, favorites, files, github, invitations, issue_labels, issue_mentions,
    issue_relations, issue_restores, issues, label_merges, labels, link_targets, live, loops, mcp_servers, me, members,
    memories, mockups, oauth, overviews, page_socket, pages, password_resets, plan_board, plan_content, plan_round,
    plans, projects, references, registrations, repositories, runners, search, search_providers, sessions, spa,
    uploads, webhooks, workspaces,
};
use crate::http::middleware::reject_nul_bytes;
use crate::http::principal::authenticate_token;
use crate::routes::API_UPLOAD_LIMIT_MB;

const PASSWORD_RESET_PER_MINUTE: u32 = 5;
const REGISTER_PER_MINUTE: u32 = 5;
const CONSENT_PER_MINUTE: u32 = 20;

fn epic_routes(route: &mut Router) {
    let epics_path = "/workspaces/{slug}/projects/{project_id}/epics";
    let epic_path = "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}";
    route.get(epics_path, epics::index);
    route.post(epics_path, epics::store);
    route.patch(epic_path, epics::update);
    route.delete(epic_path, epics::destroy);
    route.post(
        "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/restore",
        epics::restore,
    );
    route.get(
        "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/activity",
        epic_activity::index,
    );
    let epic_comments_path = "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/comments";
    let epic_comment_path = "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/comments/{comment_id}";
    route.get(epic_comments_path, epic_comments::index);
    route.post(epic_comments_path, epic_comments::store);
    route.patch(epic_comment_path, epic_comments::update);
    route.delete(epic_comment_path, epic_comments::destroy);
    route.post(
        "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/comments/{comment_id}/restore",
        epic_comments::restore,
    );
    let epic_pages_path = "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/pages";
    let epic_page_path = "/workspaces/{slug}/projects/{project_id}/epics/{epic_id}/pages/{page_id}";
    route.get(epic_pages_path, epic_pages::index);
    route.put(epic_page_path, epic_pages::update);
    route.delete(epic_page_path, epic_pages::destroy);
}

fn invitation_and_oauth_pages(route: &mut Router) {
    route.get("/invite/{token}", invitations::page);
    route.get("/settings/mcp-servers/oauth/callback", mcp_servers::oauth_callback_page);
}

fn connection_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/connections", connections::index);
    route.post("/workspaces/{slug}/connections", connections::store);
    route.patch("/workspaces/{slug}/connections/{connection_id}", connections::update);
    route.delete("/workspaces/{slug}/connections/{connection_id}", connections::destroy);
    route.post(
        "/workspaces/{slug}/connections/{connection_id}/rotate",
        connections::rotate,
    );
}

fn webhook_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/webhooks", webhooks::index);
    route.post("/workspaces/{slug}/webhooks", webhooks::store);
    let webhook_path = "/workspaces/{slug}/webhooks/{webhook_id}";
    route.get(webhook_path, webhooks::show);
    route.patch(webhook_path, webhooks::update);
    route.delete(webhook_path, webhooks::destroy);
    route.post("/workspaces/{slug}/webhooks/{webhook_id}/secret", webhooks::secret);
    route.post("/workspaces/{slug}/webhooks/{webhook_id}/test", webhooks::test);
    route.get(
        "/workspaces/{slug}/webhooks/{webhook_id}/deliveries",
        webhooks::deliveries,
    );
    route.get(
        "/workspaces/{slug}/webhooks/{webhook_id}/deliveries/{delivery_id}",
        webhooks::delivery,
    );
    route.post(
        "/workspaces/{slug}/webhooks/{webhook_id}/deliveries/{delivery_id}/resend",
        webhooks::resend_delivery,
    );
}

fn mcp_server_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/mcp-servers", mcp_servers::index);
    route.post("/workspaces/{slug}/mcp-servers", mcp_servers::store);
    route.get("/workspaces/{slug}/mcp-servers/{mcp_server_id}", mcp_servers::show);
    route.patch("/workspaces/{slug}/mcp-servers/{mcp_server_id}", mcp_servers::update);
    route.delete("/workspaces/{slug}/mcp-servers/{mcp_server_id}", mcp_servers::destroy);
    route.post(
        "/workspaces/{slug}/mcp-servers/{mcp_server_id}/refresh",
        mcp_servers::refresh,
    );
    route.post(
        "/workspaces/{slug}/mcp-servers/{mcp_server_id}/oauth/start",
        mcp_servers::oauth_start,
    );
    route.post("/workspaces/{slug}/mcp-oauth/callback", mcp_servers::oauth_callback);
}

fn label_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/labels", labels::index);
    route.get("/workspaces/{slug}/label-counts", labels::counts);
    route.post("/workspaces/{slug}/labels", labels::store);
    route.patch("/workspaces/{slug}/labels/{label_id}", labels::update);
    route.delete("/workspaces/{slug}/labels/{label_id}", labels::destroy);
    route.post("/workspaces/{slug}/labels/{label_id}/restore", labels::restore);
    route.post("/workspaces/{slug}/labels/{label_id}/merge", label_merges::store);
}

fn account_routes(route: &mut Router) {
    route.get("/me", me::show);
    route.patch("/me", me::update);
    route.delete("/me", me::destroy);
    route.get("/me/deletion", me::deletion);
}

fn repository_routes(route: &mut Router) {
    let repositories_path = "/workspaces/{slug}/projects/{project_id}/repositories";
    route.get(
        "/workspaces/{slug}/projects/{project_id}/repositories/available",
        repositories::available,
    );
    route.post(repositories_path, repositories::store);
    route.delete(
        "/workspaces/{slug}/projects/{project_id}/repositories/{repository_id}",
        repositories::destroy,
    );
}

fn memory_routes(route: &mut Router) {
    let memories_path = "/workspaces/{slug}/projects/{project_id}/memories";
    let memory_path = "/workspaces/{slug}/projects/{project_id}/memories/{memory_id}";
    route.get(memories_path, memories::index);
    route.post(memories_path, memories::store);
    route.patch(memory_path, memories::update);
    route.delete(memory_path, memories::destroy);
}

fn content_routes(route: &mut Router) {
    use crate::http::handlers::{apps, delivery_statuses};

    let apps_path = "/workspaces/{slug}/projects/{project_id}/apps";
    let versions_path = "/workspaces/{slug}/projects/{project_id}/apps/{app_id}/versions";
    route.get(apps_path, apps::index);
    route.post(apps_path, apps::store);
    route.patch("/workspaces/{slug}/projects/{project_id}/apps/{app_id}", apps::update);
    route.get(versions_path, apps::versions);
    route.post(versions_path, apps::set_version);

    let delivery_statuses_path = "/workspaces/{slug}/projects/{project_id}/apps/{app_id}/delivery-statuses";
    let delivery_status_path = "/workspaces/{slug}/projects/{project_id}/apps/{app_id}/delivery-statuses/{status_id}";
    route.get(delivery_statuses_path, delivery_statuses::index);
    route.post(delivery_statuses_path, delivery_statuses::store);
    route.patch(delivery_status_path, delivery_statuses::update);
    route.delete(delivery_status_path, delivery_statuses::destroy);

    release_routes(route);
    environment_routes(route);
    epic_routes(route);
    memory_routes(route);
    page_routes(route);
}

fn release_routes(route: &mut Router) {
    use crate::http::handlers::{deliveries, release_statuses, releases};

    let releases_path = "/workspaces/{slug}/projects/{project_id}/releases";
    let release_path = "/workspaces/{slug}/projects/{project_id}/releases/{release_id}";
    let statuses_path = "/workspaces/{slug}/projects/{project_id}/release-statuses";
    let status_path = "/workspaces/{slug}/projects/{project_id}/release-statuses/{status_id}";
    route.get(statuses_path, release_statuses::index);
    route.post(statuses_path, release_statuses::store);
    route.patch(status_path, release_statuses::update);
    route.delete(status_path, release_statuses::destroy);
    route.get(releases_path, releases::index);
    route.post(releases_path, releases::store);
    route.get(
        "/workspaces/{slug}/projects/{project_id}/releases/suggestion",
        releases::suggestion,
    );
    route.get(release_path, releases::show);
    route.patch(release_path, releases::update);
    route.delete(release_path, releases::destroy);
    route.post(
        "/workspaces/{slug}/projects/{project_id}/releases/{release_id}/ship",
        releases::ship,
    );
    route.post(
        "/workspaces/{slug}/projects/{project_id}/releases/{release_id}/restore",
        releases::restore,
    );
    route.get(
        "/workspaces/{slug}/projects/{project_id}/releases/{release_id}/activity",
        releases::activity,
    );
    route.post("/workspaces/{slug}/projects/{project_id}/deliveries", deliveries::store);
    route.patch(
        "/workspaces/{slug}/projects/{project_id}/releases/{release_id}/apps/{app_id}/delivery",
        deliveries::update,
    );
}

fn secret_routes(route: &mut Router) {
    use crate::http::handlers::secrets;

    let providers = "/workspaces/{slug}/secret-providers";
    let provider = "/workspaces/{slug}/secret-providers/{id}";
    route.get(providers, secrets::providers);
    route.post(providers, secrets::save_provider);
    route.patch(provider, secrets::save_provider);
    route.delete(provider, secrets::delete_provider);
    route.post(
        "/workspaces/{slug}/secret-providers/{id}/check",
        secrets::check_provider,
    );

    let secrets = "/workspaces/{slug}/projects/{project_id}/secrets";
    let secret = "/workspaces/{slug}/projects/{project_id}/secrets/{id}";
    route.get(secrets, secrets::index);
    route.post(secrets, secrets::save);
    route.patch(secret, secrets::save);
    route.delete(secret, secrets::destroy);
    route.post(
        "/workspaces/{slug}/projects/{project_id}/secrets/{id}/check",
        secrets::check,
    );
    route.get(
        "/workspaces/{slug}/projects/{project_id}/secret-access",
        secrets::access,
    );
}

fn environment_routes(route: &mut Router) {
    use crate::http::handlers::{deployments, environments};

    let environments_path = "/workspaces/{slug}/projects/{project_id}/environments";
    let environment_path = "/workspaces/{slug}/projects/{project_id}/environments/{environment_id}";
    route.get(environments_path, environments::index);
    route.post(environments_path, environments::store);
    route.patch(environment_path, environments::update);
    route.delete(environment_path, environments::destroy);
    let deployments_path = "/workspaces/{slug}/projects/{project_id}/deployments";
    let deployment_path = "/workspaces/{slug}/projects/{project_id}/deployments/{deployment_id}";
    route.get(deployments_path, deployments::index);
    route.post(deployments_path, deployments::store);
    route.get(deployment_path, deployments::show);
    route.patch(deployment_path, deployments::update);
}

fn page_routes(route: &mut Router) {
    let pages_path = "/workspaces/{slug}/pages";
    let page_path = "/workspaces/{slug}/pages/{page_id}";
    let favorite_path = "/workspaces/{slug}/pages/{page_id}/favorite";
    route.get(pages_path, pages::index);
    route.post(pages_path, pages::store);
    route.get("/workspaces/{slug}/pages/search", pages::search);
    route.get("/workspaces/{slug}/pages/{page_id}/linked-from", pages::linked);
    route.get("/workspaces/{slug}/link-targets", link_targets::index);
    route.get("/workspaces/{slug}/link-targets/search", link_targets::search);
    route.get(page_path, pages::show);
    route.patch(page_path, pages::update);
    route.delete(page_path, pages::destroy);
    route.post("/workspaces/{slug}/pages/{page_id}/duplicate", pages::duplicate);
    route.post("/workspaces/{slug}/pages/{page_id}/restore", pages::restore);
    route.delete("/workspaces/{slug}/pages/{page_id}/forever", pages::forever);
    route.post("/workspaces/{slug}/pages/{page_id}/discard", pages::discard);
    route.put(favorite_path, favorites::update);
    route.delete(favorite_path, favorites::destroy);
    route.get("/workspaces/{slug}/favorites", favorites::index);
}

fn issue_link_routes(route: &mut Router) {
    route.get(
        "/workspaces/{slug}/projects/{project_id}/pull-requests",
        issues::project_pull_request_marks,
    );
    route.get(
        "/workspaces/{slug}/projects/{project_id}/spend",
        issues::project_spend_marks,
    );
    route.get("/workspaces/{slug}/issues/{key}/pull-requests", issues::pull_requests);
    route.get("/workspaces/{slug}/issues/{key}/environments", issues::environments);
    route.get("/workspaces/{slug}/issues/{key}/mockups", issues::mockups);
    route.get("/workspaces/{slug}/issues/{key}/agents", issues::agents);
    route.get("/workspaces/{slug}/issues/{key}/spend", issues::spend);
    let path = "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/relations/{kind}/{other_issue_id}";
    route.put(path, issue_relations::update);
    route.delete(path, issue_relations::destroy);
    route.get(
        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/mentioned-in",
        issue_mentions::index,
    );
}

fn comment_routes(route: &mut Router) {
    let project_path = "/workspaces/{slug}/projects/{project_id}";
    for subject_path in ["issues/{issue_id}", "releases/{release_id}"] {
        let comments_path = format!("{project_path}/{subject_path}/comments");
        let comment_path = format!("{comments_path}/{{comment_id}}");
        let restore_path = format!("{comment_path}/restore");
        let reaction_path = format!("{comment_path}/reactions/{{emoji}}");
        route.get(&comments_path, comments::index);
        route.post(&comments_path, comments::store);
        route.patch(&comment_path, comments::update);
        route.delete(&comment_path, comments::destroy);
        route.post(&restore_path, comments::restore);
        route.put(&reaction_path, comment_reactions::update);
        route.delete(&reaction_path, comment_reactions::destroy);
    }
}

fn reference_routes(route: &mut Router) {
    let references_path = "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/references";
    let reference_path = "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/references/{reference_id}";
    route.get(references_path, references::index);
    route.post(references_path, references::store);
    route.patch(reference_path, references::update);
    route.delete(reference_path, references::destroy);
}

fn criteria_routes(route: &mut Router) {
    let criteria_path = "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/criteria";
    let criterion_path = "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/criteria/{criterion_id}";
    route.get(criteria_path, criteria::index);
    route.post(criteria_path, criteria::store);
    route.patch(criterion_path, criteria::update);
    route.delete(criterion_path, criteria::destroy);
}

fn file_routes(route: &mut Router) {
    let upload_limit = |bucket| {
        Throttle::per_minute(UPLOADS_PER_MINUTE)
            .and(Limit::per_day(UPLOADS_PER_DAY))
            .bucket(bucket)
    };
    route.middleware(upload_limit("uploads")).group(|route| {
        route.post("/workspaces/{slug}/uploads", uploads::store);
    });
    route.middleware(upload_limit("file-confirms")).group(|route| {
        route.post("/workspaces/{slug}/files", files::store);
    });
    route.get("/workspaces/{slug}/files/{file_id}", files::show);
    route.delete("/workspaces/{slug}/files/{file_id}", files::destroy);
}

fn workspace_routes(route: &mut Router) {
    route.get("/workspaces/{slug}", workspaces::show);
    route.patch("/workspaces/{slug}", workspaces::update);
    route.delete("/workspaces/{slug}", workspaces::destroy);
    route.post("/workspaces/{slug}/restore", workspaces::restore);
    route.get("/workspaces/{slug}/members", members::index);
    route.post("/workspaces/{slug}/members", members::store);
    route.patch("/workspaces/{slug}/members/{user_id}", members::update);
    route.post("/workspaces/{slug}/agents", agents::store);
    route.get("/workspaces/{slug}/agent-settings", agents::settings);
    route.put("/workspaces/{slug}/agents/{agent_id}/settings", agents::set_settings);
    route.get("/workspaces/{slug}/assistant/models", agents::assistant_models);
    route.get("/workspaces/{slug}/ai-providers", agents::providers);
    route.post("/workspaces/{slug}/ai-providers", agents::add_provider);
    route.put(
        "/workspaces/{slug}/ai-providers/{provider_id}/key",
        agents::replace_provider_key,
    );
    route.get(
        "/workspaces/{slug}/ai-providers/{provider_id}/models",
        agents::provider_models,
    );
    route.post(
        "/workspaces/{slug}/ai-providers/{provider_id}/models/refresh",
        agents::refresh_provider_models,
    );
    route.delete("/workspaces/{slug}/ai-providers/{provider_id}", agents::delete_provider);
    route.get("/workspaces/{slug}/search-providers", search_providers::index);
    route.post("/workspaces/{slug}/search-providers", search_providers::store);
    route.patch(
        "/workspaces/{slug}/search-providers/{search_provider_id}",
        search_providers::update,
    );
    route.put(
        "/workspaces/{slug}/search-providers/{search_provider_id}/key",
        search_providers::replace_key,
    );
    route.delete(
        "/workspaces/{slug}/search-providers/{search_provider_id}",
        search_providers::destroy,
    );
    route.delete("/workspaces/{slug}/agents/{agent_id}", agents::destroy);
    route.get("/workspaces/{slug}/runners", runners::index);
    route.delete("/workspaces/{slug}/runners/{runner_id}", runners::destroy);
}

fn session_routes(route: &mut Router) {
    let sessions_path = "/workspaces/{slug}/sessions";
    let session_path = "/workspaces/{slug}/sessions/{session_id}";
    route.get(sessions_path, agent_sessions::index);
    route.post(sessions_path, agent_sessions::store);
    route.get(session_path, agent_sessions::show);
    route.patch(session_path, agent_sessions::update);
    route.post(
        "/workspaces/{slug}/sessions/{session_id}/messages",
        agent_sessions::message,
    );
    route.post("/workspaces/{slug}/sessions/{session_id}/stop", agent_sessions::stop);
    route.post(
        "/workspaces/{slug}/sessions/{session_id}/release",
        agent_sessions::release,
    );
    route.patch(
        "/workspaces/{slug}/sessions/{session_id}/messages/{entry_id}",
        agent_sessions::update_message,
    );
    route.delete(
        "/workspaces/{slug}/sessions/{session_id}/messages/{entry_id}",
        agent_sessions::destroy_message,
    );
    route.post(
        "/workspaces/{slug}/sessions/{session_id}/messages/{entry_id}/steer",
        agent_sessions::steer_message,
    );
    route.post(
        "/workspaces/{slug}/sessions/{session_id}/run-again",
        agent_sessions::run_again,
    );
    route.get("/workspaces/{slug}/agent-choices", agent_sessions::choices);
}

fn loop_routes(route: &mut Router) {
    let loops_path = "/workspaces/{slug}/loops";
    let loop_path = "/workspaces/{slug}/loops/{loop_id}";
    route.get(loops_path, loops::index);
    route.post(loops_path, loops::store);
    route.post("/workspaces/{slug}/loops/preview", loops::preview);
    route.get(loop_path, loops::show);
    route.patch(loop_path, loops::update);
    route.delete(loop_path, loops::destroy);
    route.post("/workspaces/{slug}/loops/{loop_id}/duplicate", loops::duplicate);
    route.post("/workspaces/{slug}/loops/{loop_id}/runs", loops::run);
    route.get("/workspaces/{slug}/overview", overviews::show);
    route.put("/workspaces/{slug}/overview", overviews::update);
}

fn project_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/projects", projects::index);
    route.post("/workspaces/{slug}/projects", projects::store);
    route.patch("/workspaces/{slug}/projects/{project_id}", projects::update);
    route.delete("/workspaces/{slug}/projects/{project_id}", projects::destroy);
}

fn plan_routes(route: &mut Router) {
    let plans_path = "/workspaces/{slug}/plans";
    let plan_path = "/workspaces/{slug}/plans/{plan_id}";
    let item_path = "/workspaces/{slug}/plans/{plan_id}/items/{plan_item_id}";
    route.get(plans_path, plans::index);
    route.post(plans_path, plans::store);
    route.get(plan_path, plans::show);
    route.patch(plan_path, plans::update);
    route.delete(plan_path, plans::destroy);
    route.post("/workspaces/{slug}/plans/{plan_id}/restore", plans::restore);
    route.post("/workspaces/{slug}/plans/{plan_id}/session", plans::session);
    route.post("/workspaces/{slug}/plans/{plan_id}/items", plans::store_item);
    route.patch(item_path, plans::update_item);
    route.delete(item_path, plans::destroy_item);
    route.post(
        "/workspaces/{slug}/plans/{plan_id}/items/{plan_item_id}/restore",
        plans::restore_removed_item,
    );
    route.post("/workspaces/{slug}/plans/{plan_id}/create", plans::create);
    route.post("/workspaces/{slug}/plans/{plan_id}/create/undo", plans::undo);
    route.get("/workspaces/{slug}/plans/{plan_id}/replies", plans::replies);
    route.post(
        "/workspaces/{slug}/plans/{plan_id}/replies/{change_id}/undo",
        plans::undo_reply_changes,
    );
    plan_tab_routes(route);
}

fn plan_tab_routes(route: &mut Router) {
    let board_path = "/workspaces/{slug}/plans/{plan_id}/board";
    let fact_path = "/workspaces/{slug}/plans/{plan_id}/facts/{plan_item_id}";
    let round_path = "/workspaces/{slug}/plans/{plan_id}/round";
    let scratchpad_path = "/workspaces/{slug}/plans/{plan_id}/scratchpad";
    let reference_path = "/workspaces/{slug}/plans/{plan_id}/references/{reference_id}";
    route.get(board_path, plan_board::show);
    route.patch(board_path, plan_board::update);
    route.get("/workspaces/{slug}/plans/{plan_id}/facts", plan_content::facts);
    route.post("/workspaces/{slug}/plans/{plan_id}/facts", plan_content::store_fact);
    route.patch(fact_path, plan_content::update_fact);
    route.delete(fact_path, plan_content::destroy_fact);
    route.post(
        "/workspaces/{slug}/plans/{plan_id}/facts/{plan_item_id}/restore",
        plan_content::restore_fact,
    );
    route.get(round_path, plan_round::show);
    route.post(round_path, plan_round::end);
    route.post(
        "/workspaces/{slug}/plans/{plan_id}/round/{plan_item_id}",
        plan_round::answer,
    );
    route.get(scratchpad_path, plan_content::scratchpad);
    route.put(scratchpad_path, plan_content::update_scratchpad);
    route.get(
        "/workspaces/{slug}/plans/{plan_id}/references",
        plan_content::references,
    );
    route.post(
        "/workspaces/{slug}/plans/{plan_id}/references",
        plan_content::store_reference,
    );
    route.patch(reference_path, plan_content::update_reference);
    route.delete(reference_path, plan_content::destroy_reference);
}

fn mockup_routes(route: &mut Router) {
    let mockups_path = "/workspaces/{slug}/mockups";
    let plan_path = "/workspaces/{slug}/plans/{plan_id}/mockups";
    let mockup_path = "/workspaces/{slug}/mockups/{mockup_ref}";
    let comment_path = "/workspaces/{slug}/mockups/{mockup_ref}/comments/{comment_id}";
    route.get(mockups_path, mockups::index);
    route.get("/workspaces/{slug}/mockup-previews", mockups::preview_index);
    route.post(mockups_path, mockups::store);
    route.get(plan_path, mockups::plan_index);
    route.post(plan_path, mockups::plan_store);
    route.get(mockup_path, mockups::show);
    route.patch(mockup_path, mockups::update);
    route.delete(mockup_path, mockups::destroy);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/restore", mockups::restore);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/edits", mockups::edits);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/duplicate", mockups::duplicate);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/variants", mockups::variant);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/use", mockups::use_this);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/use/undo", mockups::undo_use);
    route.get("/workspaces/{slug}/mockups/{mockup_ref}/versions", mockups::versions);
    route.post(
        "/workspaces/{slug}/mockups/{mockup_ref}/versions",
        mockups::store_version,
    );
    route.get(
        "/workspaces/{slug}/mockups/{mockup_ref}/versions/{number}",
        mockups::version,
    );
    route.post(
        "/workspaces/{slug}/mockups/{mockup_ref}/versions/{number}/restore",
        mockups::use_version,
    );
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/approve", mockups::approve);
    route.post("/workspaces/{slug}/mockups/{mockup_ref}/unapprove", mockups::unapprove);
    route.post(
        "/workspaces/{slug}/mockups/{mockup_ref}/comments",
        mockups::store_comment,
    );
    route.patch(comment_path, mockups::update_comment);
    route.delete(comment_path, mockups::destroy_comment);
    route.post(
        "/workspaces/{slug}/mockups/{mockup_ref}/comments/{comment_id}/restore",
        mockups::restore_comment,
    );
}

fn consent_routes(route: &mut Router) {
    route.get("/oauth/clients/{client_id}", oauth::client);
    route
        .middleware(Throttle::per_minute(CONSENT_PER_MINUTE).bucket("oauth-consent"))
        .group(|route| {
            route.post("/oauth/consent", oauth::consent);
        });
    route
        .middleware(Throttle::per_minute(CONSENT_PER_MINUTE).bucket("oauth-device-code"))
        .group(|route| {
            route.post("/oauth/device/lookup", oauth::device_lookup);
            route.post("/oauth/device", oauth::device_decision);
        });
}

fn file_download_routes(route: &mut Router) {
    route
        .get("/files/{file_id}", files::download)
        .middleware(ValidateSignature);
}

fn github_routes(route: &mut Router) {
    route.middleware(github::human_only).group(|route| {
        route.get("/workspaces/{slug}/github", github::index);
        route.post("/workspaces/{slug}/github/start", github::start);
        route.post("/github/callback", github::callback);
        route.post("/github/installations", github::pick);
        route.delete("/workspaces/{slug}/github/{code_host_id}", github::disconnect);
    });
}

// Not behind Authenticate: a Clerk socket proves itself with its first frame.
fn socket_routes(route: &mut Router) {
    route.get("/workspaces/{slug}/ws", live::show);
    // Reads a token only to refuse it: a read-only key passes every GET.
    route.middleware(authenticate_token).group(|route| {
        route.get("/workspaces/{slug}/pages/{page_id}/ws", page_socket::show);
    });
}

pub fn routes(route: &mut Router, auth: &Auth) {
    // The SPA's JSON endpoints live here, not in api.rs: password mode needs the web group's session cookie and CSRF check.
    route
        .prefix("/api")
        .middleware(LimitUploads::megabytes(API_UPLOAD_LIMIT_MB))
        .middleware(reject_nul_bytes)
        .group(|route| {
            route.get("/config", config::show);

            if auth.mode == AuthMode::Password {
                // Closed sign-up answers 403 here, before validation, so the `unique` email error can't probe which accounts exist.
                if auth.signup_open() {
                    route
                        .middleware(Throttle::per_minute(REGISTER_PER_MINUTE).bucket("register"))
                        .group(|route| {
                            route.post("/register", registrations::store);
                        });
                } else {
                    route.post("/register", async || Err::<(), _>(laravel::abort(403)));
                }
                route.post("/login", sessions::store);
                route.post("/logout", sessions::destroy);

                route
                    .middleware(Throttle::per_minute(PASSWORD_RESET_PER_MINUTE).bucket("password-reset"))
                    .group(|route| {
                        route.post("/forgot-password", password_resets::create);
                        route.post("/reset-password", password_resets::update);
                    });
            }

            route.get("/invitations/{token}", invitations::show);

            socket_routes(route);

            route.middleware(Authenticate::via::<AppGuard>()).group(|route| {
                connection_routes(route);
                github_routes(route);
                mcp_server_routes(route);
                secret_routes(route);
                consent_routes(route);
            });

            route
                .without_middleware::<PreventRequestForgery>()
                .middleware(authenticate_token)
                .middleware(Authenticate::via::<AppGuard>())
                .group(|route| {
                    account_routes(route);
                    route.post("/workspaces", workspaces::store);
                    workspace_routes(route);
                    session_routes(route);
                    loop_routes(route);
                    plan_routes(route);
                    mockup_routes(route);
                    route.post(
                        "/workspaces/{slug}/invitations/{invitation_id}/resend",
                        invitations::resend,
                    );
                    route.delete("/workspaces/{slug}/invitations/{invitation_id}", invitations::destroy);
                    project_routes(route);
                    repository_routes(route);
                    route.get("/workspaces/{slug}/projects/{project_id}/issues", issues::index);
                    route.post("/workspaces/{slug}/projects/{project_id}/issues", issues::store);
                    route.get("/workspaces/{slug}/projects/{project_id}/statuses", issues::statuses);
                    content_routes(route);
                    route.get("/workspaces/{slug}/issues", issues::search);
                    route.get("/workspaces/{slug}/search", search::index);
                    route.get("/workspaces/{slug}/issues/{key}", issues::show);
                    file_routes(route);
                    reference_routes(route);
                    criteria_routes(route);
                    label_routes(route);
                    webhook_routes(route);
                    route.patch(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}",
                        issues::update,
                    );
                    route.delete(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}",
                        issues::destroy,
                    );
                    route.post(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/restore",
                        issue_restores::store,
                    );
                    route.put(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/labels",
                        issue_labels::update,
                    );
                    route.get(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/relations",
                        issue_relations::index,
                    );
                    issue_link_routes(route);
                    route.get(
                        "/workspaces/{slug}/projects/{project_id}/issues/{issue_id}/activity",
                        activity::index,
                    );
                    comment_routes(route);
                    route.post("/invitations/{token}/accept", invitations::accept);
                });
        });

    // The link in the reset email; the framework needs the route in every mode.
    route.get("/reset-password/{token}", password_resets::show);

    invitation_and_oauth_pages(route);

    file_download_routes(route);

    route.fallback(spa::show);
}
