#[expect(dead_code, reason = "the shared http helpers are used by other test files")]
#[path = "common/http.rs"]
mod http;
#[expect(dead_code, reason = "the shared roster has helpers other test files use")]
#[path = "common/roster.rs"]
mod roster;

use app::mail::InvitationEmail;
use app::models::{User, Workspace, WorkspaceInvitation};
use http::a_project;
use laravel::mail;
use laravel::model::update;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, invite, join, join_disabled, last_sync_id};
use serde_json::{Value, json};

fn members_url(slug: &str) -> String {
    format!("/api/workspaces/{slug}/members")
}

fn member_url(slug: &str, user: &User) -> String {
    format!("/api/workspaces/{slug}/members/{}", user.id)
}

// GIVEN workspace "acme" with an owner, an active member, a disabled member, a pending invitation, an expired one and a revoked one
// WHEN an active member lists the members
// THEN they see all three members with their status and only the pending invitation
// AND the reply carries no token hash
#[laravel::test]
async fn an_active_member_sees_members_and_pending_invitations(app: Application) {
    let (owner, member, gone) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("gone@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    join_disabled(&workspace, &gone).await;
    invite(&workspace, &owner, "pending@example.com", "pending").await;
    let mut expired = invite(&workspace, &owner, "expired@example.com", "expired").await;
    update!(expired {
        expires_at: laravel::now().minus(1.days()).timestamp()
    })
    .await
    .expect("an expired invitation");
    let mut revoked = invite(&workspace, &owner, "revoked@example.com", "revoked").await;
    update!(revoked {
        revoked_at: laravel::now()
    })
    .await
    .expect("a revoked invitation");

    let body = app
        .get(members_url("acme"))
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_json_count_at("members", 3)
        .assert_json_count_at("invitations", 1)
        .assert_json_path("invitations.0.email", "pending@example.com")
        .assert_json_path("members.2.status", "disabled")
        .assert_json_path("members.2.email", "gone@example.com")
        .json();

    assert!(!body.to_string().contains("token_hash"));
}

// GIVEN workspace "acme" and a user who belongs only to "beta"
// WHEN they call each members and invitations endpoint of "acme", or of a slug that does not exist
// THEN every reply is 404
#[laravel::test]
async fn a_non_member_gets_404_on_every_endpoint(app: Application) {
    let (owner, outsider) = (a_user("owner@example.com").await, a_user("out@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&outsider, "beta").await;
    let invitation = invite(&workspace, &owner, "pending@example.com", "pending").await;
    let body = json!({ "emails": ["new@example.com"], "role": "member" });

    for slug in ["acme", "missing"] {
        app.get(members_url(slug)).acting_as(&outsider).await.assert_not_found();
        app.post(members_url(slug))
            .json(&body)
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.patch(member_url(slug, &owner))
            .json(json!({ "role": "admin" }))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.post(format!("/api/workspaces/{slug}/invitations/{}/resend", invitation.id))
            .acting_as(&outsider)
            .await
            .assert_not_found();
        app.delete(format!("/api/workspaces/{slug}/invitations/{}", invitation.id))
            .acting_as(&outsider)
            .await
            .assert_not_found();
    }
}

// GIVEN a member of "acme" and a pending invitation
// WHEN they add a member, change a role, resend or revoke the invitation
// THEN every reply is 403 and no row changes
#[laravel::test]
async fn a_member_cannot_manage_members(app: Application) {
    let (owner, member, target) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("target@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    join(&workspace, &target, "member").await;
    let invitation = invite(&workspace, &owner, "pending@example.com", "pending").await;
    let sync_before = last_sync_id(&workspace).await;

    app.post(members_url("acme"))
        .json(json!({ "emails": ["new@example.com"], "role": "member" }))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.patch(member_url("acme", &target))
        .json(json!({ "role": "admin" }))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.post(format!("/api/workspaces/acme/invitations/{}/resend", invitation.id))
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.delete(format!("/api/workspaces/acme/invitations/{}", invitation.id))
        .acting_as(&member)
        .await
        .assert_forbidden();

    app.assert_database_count("workspace_members", 3).await;
    app.assert_database_count("workspace_invitations", 1).await;
    app.assert_database_has("workspace_members", json!({ "user_id": target.id, "role": "member" }))
        .await;
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN an owner who has sent 40 of the 50 invitation emails allowed an hour
// WHEN they add 11 emails, then 1 more, then resend an invitation
// THEN every reply is 429, and no invitation is written and no email is queued beyond the first 40
#[laravel::test]
async fn invitation_emails_are_limited_per_user_per_hour(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let mail = mail::fake();
    let emails = |range: std::ops::Range<u32>| -> Vec<String> {
        range.map(|number| format!("user{number}@example.com")).collect()
    };
    for batch in [0..20, 20..40] {
        app.post(members_url("acme"))
            .json(json!({ "emails": emails(batch), "role": "member" }))
            .acting_as(&owner)
            .await
            .assert_created();
    }
    let sync_before = last_sync_id(&workspace).await;
    let first = WorkspaceInvitation::first_where(WorkspaceInvitation::email.eq("user0@example.com"))
        .await
        .expect("a query")
        .expect("an invitation");

    app.post(members_url("acme"))
        .json(json!({ "emails": emails(40..51), "role": "member" }))
        .acting_as(&owner)
        .await
        .assert_status(429);
    app.post(members_url("acme"))
        .json(json!({ "emails": emails(40..42), "role": "member" }))
        .acting_as(&owner)
        .await
        .assert_status(429);
    app.post(format!("/api/workspaces/acme/invitations/{}/resend", first.id))
        .acting_as(&owner)
        .await
        .assert_status(429);

    app.assert_database_count("workspace_invitations", 40).await;
    mail.assert_queued_times::<InvitationEmail>(40);
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN an owner of "acme"
// WHEN they POST 21 emails, no emails, an invalid email, an email with a NUL byte, an oversized email, or the role owner
// THEN each reply is 422 and nothing is written
#[laravel::test]
async fn invalid_member_input_is_unprocessable(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let too_many: Vec<String> = (0..21).map(|number| format!("user{number}@example.com")).collect();
    let oversized = format!("{}@example.com", "a".repeat(250));

    for body in [
        json!({ "emails": too_many, "role": "member" }),
        json!({ "emails": [], "role": "member" }),
        json!({ "emails": ["not-an-email"], "role": "member" }),
        json!({ "emails": [oversized], "role": "member" }),
        json!({ "emails": ["new@example.com"], "role": "owner" }),
        json!({ "emails": ["new@example.com"] }),
    ] {
        app.post(members_url("acme"))
            .json(body)
            .acting_as(&owner)
            .await
            .assert_unprocessable();
    }

    app.assert_database_count("workspace_members", 1).await;
    app.assert_database_empty("workspace_invitations").await;
    assert_eq!(last_sync_id(&workspace).await, 0);
}

// GIVEN a member who is in both "acme" and "beta"
// WHEN an owner of "acme" makes them an admin, then disables them, then enables them
// THEN each reply shows the new role and status with a sync id one higher than before
// AND their "beta" membership never changes
#[laravel::test]
async fn a_manager_changes_a_members_role_and_status(app: Application) {
    let (owner, other_owner, member) = (
        a_user("owner@example.com").await,
        a_user("other@example.com").await,
        a_user("member@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&other_owner, "beta").await;
    let beta = Workspace::first_where(Workspace::slug.eq("beta"))
        .await
        .expect("a query")
        .expect("beta");
    join(&workspace, &member, "member").await;
    join(&beta, &member, "member").await;

    let mut sync_id = last_sync_id(&workspace).await;
    for (body, role, status) in [
        (json!({ "role": "admin" }), "admin", "active"),
        (json!({ "status": "disabled" }), "admin", "disabled"),
        (json!({ "status": "active", "role": "member" }), "member", "active"),
    ] {
        let reply = app
            .patch(member_url("acme", &member))
            .json(body)
            .acting_as(&owner)
            .await
            .assert_ok()
            .assert_json_path("member.role", role)
            .assert_json_path("member.status", status)
            .assert_json_path("member.email", "member@example.com")
            .json();

        sync_id += 1;
        assert_eq!(reply["sync_id"], sync_id);
        assert_eq!(last_sync_id(&workspace).await, sync_id);
    }

    app.assert_database_has(
        "workspace_members",
        json!({ "workspace_id": beta.id, "user_id": member.id, "role": "member", "removed_at": null }),
    )
    .await;
}

// GIVEN an admin and an owner in "acme", and a member of "beta" only
// WHEN the admin changes themselves, changes the owner, grants the role owner, targets the beta member, or uses an id that is not a UUID
// THEN the replies are 403, 403, 422, 404 and 404
// AND no row changes
#[laravel::test]
async fn a_manager_cannot_change_themselves_an_owner_or_a_stranger(app: Application) {
    let (owner, admin, member, stranger) = (
        a_user("owner@example.com").await,
        a_user("admin@example.com").await,
        a_user("member@example.com").await,
        a_user("stranger@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    join(&workspace, &member, "member").await;
    a_workspace(&stranger, "beta").await;
    let sync_before = last_sync_id(&workspace).await;
    let patch = |url: String, body: Value| app.patch(url).json(body).acting_as(&admin);

    patch(member_url("acme", &admin), json!({ "role": "member" }))
        .await
        .assert_forbidden();
    patch(member_url("acme", &owner), json!({ "status": "disabled" }))
        .await
        .assert_forbidden();
    patch(member_url("acme", &member), json!({ "role": "owner" }))
        .await
        .assert_unprocessable();
    patch(member_url("acme", &member), json!({ "status": "gone" }))
        .await
        .assert_unprocessable();
    patch(member_url("acme", &stranger), json!({ "role": "member" }))
        .await
        .assert_not_found();
    for id in ["not-a-uuid", "%00", "00000000-0000-0000-0000-000000000000"] {
        patch(
            format!("/api/workspaces/acme/members/{id}"),
            json!({ "role": "member" }),
        )
        .await
        .assert_not_found();
    }

    app.assert_database_has("workspace_members", json!({ "user_id": admin.id, "role": "admin" }))
        .await;
    app.assert_database_has("workspace_members", json!({ "user_id": owner.id, "role": "owner" }))
        .await;
    app.assert_database_has(
        "workspace_members",
        json!({ "user_id": member.id, "role": "member", "removed_at": null }),
    )
    .await;
    assert_eq!(last_sync_id(&workspace).await, sync_before);
}

// GIVEN a workspace with a member and a pending invitation, and a key limited to project PAY
// WHEN the limited key lists the members
// THEN the reply names both members and their roles but carries no email
// AND no pending invitation is listed
#[laravel::test]
async fn a_project_limited_key_lists_members_without_emails(app: Application) {
    let (owner, member) = (a_user("owner@example.com").await, a_user("member@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    invite(&workspace, &owner, "pending@example.com", "pending").await;
    let pay = a_project(&app, "acme", &owner, "PAY").await;
    let limited = app
        .post("/api/workspaces/acme/connections")
        .json(json!({ "name": "PAY only", "scope": "read", "project_ids": [pay["project_id"]] }))
        .acting_as(&owner)
        .await
        .assert_created()
        .json()["token"]
        .as_str()
        .expect("a token")
        .to_owned();

    let body = app
        .get(members_url("acme"))
        .token(&limited)
        .await
        .assert_ok()
        .assert_json_count_at("members", 2)
        .assert_json_count_at("invitations", 0)
        .assert_json_path("members.1.role", "member")
        .json();

    assert!(!body.to_string().contains("@example.com"));
}
