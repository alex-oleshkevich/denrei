#[path = "common/roster.rs"]
mod roster;

use app::mail::InvitationEmail;
use app::models::WorkspaceInvitation;
use laravel::mail;
use laravel::model::update;
use laravel::testing::prelude::*;
use roster::{a_user, a_workspace, invite, join, join_disabled, last_sync_id};

const TOKEN: &str = "known0token0for0tests";

async fn reload(invitation: &WorkspaceInvitation) -> WorkspaceInvitation {
    WorkspaceInvitation::find_or_fail(invitation.id)
        .await
        .expect("the invitation")
}

fn token_in(url: &str) -> String {
    url.rsplit_once("/invite/").expect("an invite link").1.to_owned()
}

// GIVEN an admin of "acme" and an email with no account
// WHEN the admin adds it as a member
// THEN one pending invitation exists with the role, and one email is queued to that address
// AND the email's link is the app URL plus /invite/<token>
// AND the stored hash is the SHA-256 of the token, not the token
// AND the sync id grew by one
#[laravel::test]
async fn adding_an_email_without_an_account_invites_it(app: Application) {
    let (owner, admin) = (a_user("owner@example.com").await, a_user("admin@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    let mail = mail::fake();
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post("/api/workspaces/acme/members")
        .json(json!({ "emails": ["New@Example.com"], "role": "member" }))
        .acting_as(&admin)
        .await
        .assert_created()
        .assert_json_count_at("invited", 1)
        .assert_json_path("invited.0.email", "new@example.com")
        .assert_json_path("invited.0.role", "member")
        .json();

    let invitation = WorkspaceInvitation::first_where(WorkspaceInvitation::email.eq("new@example.com"))
        .await
        .expect("a query")
        .expect("an invitation");
    mail.assert_queued_times::<InvitationEmail>(1);
    let queued = mail.queued::<InvitationEmail>();
    let url = queued[0].mailable().url.clone();
    let token = token_in(&url);
    assert!(queued[0].has_to("new@example.com"));
    assert!(url.starts_with(&laravel::config().app.url), "{url}");
    assert_ne!(invitation.token_hash, token);
    assert_eq!(invitation.token_hash, WorkspaceInvitation::hash_token(&token));
    assert_eq!(invitation.invited_by, admin.id);
    assert_eq!(reply["invited"][0]["invitation_id"], invitation.id.to_string());
    assert_eq!(reply["sync_id"], last_sync_id(&workspace).await);
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
}

// GIVEN a pending invitation for "new@example.com" as a member
// WHEN the owner adds that email again as an admin
// THEN the same row has a new hash, a later expiry and the admin role
// AND no second invitation exists, and a new email is queued
#[laravel::test]
async fn adding_an_invited_email_again_refreshes_the_invitation(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let mut before = invite(&workspace, &owner, "new@example.com", TOKEN).await;
    update!(before {
        expires_at: laravel::now().plus(1.days()).timestamp()
    })
    .await
    .expect("a shorter expiry");
    let mail = mail::fake();

    app.post("/api/workspaces/acme/members")
        .json(json!({ "emails": ["new@example.com"], "role": "admin" }))
        .acting_as(&owner)
        .await
        .assert_created();

    let after = reload(&before).await;
    app.assert_database_count("workspace_invitations", 1).await;
    mail.assert_queued_times::<InvitationEmail>(1);
    assert_ne!(after.token_hash, before.token_hash);
    assert!(after.expires_at > before.expires_at);
    assert_eq!(after.role, "admin");
}

// GIVEN a pending invitation
// WHEN a manager resends it
// THEN its hash and expiry change, a new email is queued, and the sync id grows by one
// WHEN a manager then revokes it
// THEN it is marked revoked, the sync id grows by one, and the resent link and the first link are both 404
#[laravel::test]
async fn resending_replaces_the_link_and_revoking_ends_it(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let mut before = invite(&workspace, &owner, "new@example.com", TOKEN).await;
    update!(before {
        expires_at: laravel::now().plus(1.days()).timestamp()
    })
    .await
    .expect("a shorter expiry");
    let mail = mail::fake();
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post(format!("/api/workspaces/acme/invitations/{}/resend", before.id))
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_json_path("invitation.email", "new@example.com")
        .json();

    let resent = reload(&before).await;
    let new_token = token_in(&mail.queued::<InvitationEmail>()[0].mailable().url);
    assert_ne!(resent.token_hash, before.token_hash);
    assert!(resent.expires_at > before.expires_at);
    assert_eq!(resent.token_hash, WorkspaceInvitation::hash_token(&new_token));
    assert_eq!(reply["sync_id"], sync_before + 1);
    app.get(format!("/api/invitations/{TOKEN}")).await.assert_not_found();
    app.get(format!("/api/invitations/{new_token}")).await.assert_ok();

    let revoked = app
        .delete(format!("/api/workspaces/acme/invitations/{}", before.id))
        .acting_as(&owner)
        .await
        .assert_ok()
        .json();

    assert!(reload(&before).await.revoked_at.is_some());
    assert_eq!(revoked["sync_id"], sync_before + 2);
    assert_eq!(last_sync_id(&workspace).await, sync_before + 2);
    app.get(format!("/api/invitations/{new_token}"))
        .await
        .assert_not_found();
    app.post(format!("/api/workspaces/acme/invitations/{}/resend", before.id))
        .acting_as(&owner)
        .await
        .assert_not_found();
}

// GIVEN an invitation in "acme"
// WHEN an owner of "beta" resends or revokes it through their own workspace, or the id is not a UUID
// THEN the replies are 404 and the invitation is unchanged
#[laravel::test]
async fn an_invitation_is_invisible_through_another_workspace(app: Application) {
    let (owner, other) = (a_user("owner@example.com").await, a_user("other@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    a_workspace(&other, "beta").await;
    let invitation = invite(&workspace, &owner, "new@example.com", TOKEN).await;

    app.post(format!("/api/workspaces/beta/invitations/{}/resend", invitation.id))
        .acting_as(&other)
        .await
        .assert_not_found();
    app.delete(format!("/api/workspaces/beta/invitations/{}", invitation.id))
        .acting_as(&other)
        .await
        .assert_not_found();
    for id in ["not-a-uuid", "%00"] {
        app.delete(format!("/api/workspaces/acme/invitations/{id}"))
            .acting_as(&owner)
            .await
            .assert_not_found();
    }

    let unchanged = reload(&invitation).await;
    assert_eq!(unchanged.token_hash, invitation.token_hash);
    assert!(unchanged.revoked_at.is_none());
}

// GIVEN a valid token, and tokens that are expired, accepted, revoked, unknown or oddly formed
// WHEN anyone, signed in or not, GETs /api/invitations/<token>
// THEN the valid one shows the workspace name and slug, the email, the role and the inviter's name
// AND every other token is 404, never 500
#[laravel::test]
async fn an_invitation_preview_is_only_for_a_pending_token(app: Application) {
    let owner = a_user("owner@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    invite(&workspace, &owner, "new@example.com", TOKEN).await;
    let mut expired = invite(&workspace, &owner, "old@example.com", "expired0token").await;
    update!(expired {
        expires_at: laravel::now().minus(1.hours()).timestamp()
    })
    .await
    .expect("an expired invitation");
    let mut accepted = invite(&workspace, &owner, "done@example.com", "accepted0token").await;
    update!(accepted {
        accepted_at: laravel::now()
    })
    .await
    .expect("an accepted invitation");
    let mut revoked = invite(&workspace, &owner, "no@example.com", "revoked0token").await;
    update!(revoked {
        revoked_at: laravel::now()
    })
    .await
    .expect("a revoked invitation");

    app.get(format!("/api/invitations/{TOKEN}"))
        .await
        .assert_ok()
        .assert_exact_json(json!({
            "workspace": { "name": "Acme", "slug": "acme" },
            "email": "new@example.com",
            "role": "member",
            "invited_by_name": "Ada",
        }));

    for token in [
        "expired0token",
        "accepted0token",
        "revoked0token",
        "unknown0token",
        "bad%00token",
        "bad%20token",
        &"a".repeat(500),
    ] {
        app.get(format!("/api/invitations/{token}")).await.assert_not_found();
    }
}

// GIVEN a pending invitation for ada@example.com as a member
// WHEN a signed-in user with that email accepts it
// THEN they are an active member of "acme", the invitation is accepted, and the reply names the workspace
// AND the sync id grew by one
// WHEN they accept it again
// THEN the reply is 404
#[laravel::test]
async fn accepting_an_invitation_makes_the_user_a_member(app: Application) {
    let owner = a_user("owner@example.com").await;
    let ada = a_user("ada@example.com").await;
    let workspace = a_workspace(&owner, "acme").await;
    let invitation = invite(&workspace, &owner, "ada@example.com", TOKEN).await;
    let sync_before = last_sync_id(&workspace).await;

    let reply = app
        .post(format!("/api/invitations/{TOKEN}/accept"))
        .acting_as(&ada)
        .await
        .assert_ok()
        .assert_json_path("workspace.slug", "acme")
        .assert_json_path("workspace.role", "member")
        .json();

    app.assert_database_has(
        "workspace_members",
        json!({ "workspace_id": workspace.id, "user_id": ada.id, "role": "member", "removed_at": null }),
    )
    .await;
    assert!(reload(&invitation).await.accepted_at.is_some());
    assert_eq!(reply["sync_id"], sync_before + 1);
    assert_eq!(last_sync_id(&workspace).await, sync_before + 1);
    app.post(format!("/api/invitations/{TOKEN}/accept"))
        .acting_as(&ada)
        .await
        .assert_not_found();
}

// GIVEN a pending invitation for ada@example.com
// WHEN a signed-in user with a different email accepts it
// THEN the reply is 403, they are not a member, the invitation stays pending, and the sync id is unchanged
#[laravel::test]
async fn accepting_with_another_email_is_forbidden(app: Application) {
    let (owner, mallory) = (a_user("owner@example.com").await, a_user("mallory@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    let invitation = invite(&workspace, &owner, "ada@example.com", TOKEN).await;

    app.post(format!("/api/invitations/{TOKEN}/accept"))
        .acting_as(&mallory)
        .await
        .assert_forbidden();

    app.assert_database_count("workspace_members", 1).await;
    assert!(reload(&invitation).await.accepted_at.is_none());
    assert_eq!(last_sync_id(&workspace).await, 0);
}

// GIVEN a request for /invite/<token>
// WHEN the page is served
// THEN the response says no-referrer, so the token is not sent on to other sites
#[laravel::test]
async fn the_invite_page_sends_no_referrer(app: Application) {
    app.get(format!("/invite/{TOKEN}"))
        .await
        .assert_header("referrer-policy", "no-referrer");
}

// GIVEN a pending invitation whose preview was just read
// WHEN a manager revokes it and the invitee then accepts it
// THEN the accept is 404 and the invitee is not a member
#[laravel::test]
async fn accepting_a_revoked_invitation_is_not_found(app: Application) {
    let (owner, ada) = (a_user("owner@example.com").await, a_user("ada@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    let invitation = invite(&workspace, &owner, "ada@example.com", TOKEN).await;

    app.get(format!("/api/invitations/{TOKEN}")).await.assert_ok();
    app.delete(format!("/api/workspaces/acme/invitations/{}", invitation.id))
        .acting_as(&owner)
        .await
        .assert_ok();
    app.post(format!("/api/invitations/{TOKEN}/accept"))
        .acting_as(&ada)
        .await
        .assert_not_found();

    app.assert_database_missing("workspace_members", json!({ "user_id": ada.id }))
        .await;
}

// GIVEN an invitation sent by the owner
// WHEN an admin resends it
// THEN its inviter is the admin, and the preview names the admin
#[laravel::test]
async fn resending_makes_the_resender_the_inviter(app: Application) {
    let (owner, mut admin) = (a_user("owner@example.com").await, a_user("admin@example.com").await);
    update!(admin { name: "Grace" }).await.expect("a renamed user");
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    let invitation = invite(&workspace, &owner, "new@example.com", TOKEN).await;
    let mail = mail::fake();

    app.post(format!("/api/workspaces/acme/invitations/{}/resend", invitation.id))
        .acting_as(&admin)
        .await
        .assert_ok();

    let new_token = token_in(&mail.queued::<InvitationEmail>()[0].mailable().url);
    assert_eq!(mail.queued::<InvitationEmail>()[0].mailable().invited_by_name, "Grace");
    assert_eq!(reload(&invitation).await.invited_by, admin.id);
    app.get(format!("/api/invitations/{new_token}"))
        .await
        .assert_json_path("invited_by_name", "Grace");
}

// GIVEN a disabled member of "acme" holding a pending invitation to the same email
// WHEN they accept it
// THEN the reply is 422 saying the membership is disabled, and the invitation stays pending
#[laravel::test]
async fn a_disabled_member_accepting_is_told_they_are_disabled(app: Application) {
    let (owner, ada) = (a_user("owner@example.com").await, a_user("ada@example.com").await);
    let workspace = a_workspace(&owner, "acme").await;
    join_disabled(&workspace, &ada).await;
    let invitation = invite(&workspace, &owner, "ada@example.com", TOKEN).await;

    let reply = app
        .post(format!("/api/invitations/{TOKEN}/accept"))
        .json(json!({}))
        .acting_as(&ada)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"])
        .json();

    assert!(
        reply["errors"]["email"][0]
            .as_str()
            .expect("a message")
            .contains("disabled")
    );
    assert!(reload(&invitation).await.accepted_at.is_none());
}

// GIVEN an admin of "acme"
// WHEN the admin adds a new email with send_email false
// THEN the reply carries an invite URL, the invitation is pending, and no email is queued
// AND the URL's token matches the stored hash and lets the invited user accept
#[laravel::test]
async fn adding_without_an_email_returns_a_link_that_accepts(app: Application) {
    let (owner, admin, ada) = (
        a_user("owner@example.com").await,
        a_user("admin@example.com").await,
        a_user("ada@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &admin, "admin").await;
    let mail = mail::fake();

    let reply = app
        .post("/api/workspaces/acme/members")
        .json(json!({ "emails": ["ada@example.com"], "role": "member", "send_email": false }))
        .acting_as(&admin)
        .await
        .assert_created()
        .json();

    mail.assert_queued_times::<InvitationEmail>(0);
    let url = reply["invite_url"].as_str().expect("an invite url");
    assert!(url.starts_with(&laravel::config().app.url), "{url}");
    let invitation = WorkspaceInvitation::first_where(WorkspaceInvitation::email.eq("ada@example.com"))
        .await
        .expect("a query")
        .expect("an invitation");
    assert_eq!(invitation.token_hash, WorkspaceInvitation::hash_token(&token_in(url)));
    app.post(format!("/api/invitations/{}/accept", token_in(url)))
        .acting_as(&ada)
        .await
        .assert_ok()
        .assert_json_path("workspace.slug", "acme");
}

// GIVEN an owner of "acme"
// WHEN they add an email with send_email true, or without the field
// THEN an email is queued and invite_url is null
#[laravel::test]
async fn adding_with_an_email_returns_no_link(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;
    let mail = mail::fake();

    for body in [
        json!({ "emails": ["a@example.com"], "role": "member", "send_email": true }),
        json!({ "emails": ["b@example.com"], "role": "member" }),
    ] {
        let reply = app
            .post("/api/workspaces/acme/members")
            .json(body)
            .acting_as(&owner)
            .await
            .assert_created()
            .json();
        assert!(reply["invite_url"].is_null());
    }

    mail.assert_queued_times::<InvitationEmail>(2);
}

// GIVEN an owner of "acme"
// WHEN they ask for a link with no email, or with two emails
// THEN both replies are 422 and no invitation exists
#[laravel::test]
async fn a_link_is_made_for_exactly_one_email(app: Application) {
    let owner = a_user("owner@example.com").await;
    a_workspace(&owner, "acme").await;

    for emails in [json!([]), json!(["a@example.com", "b@example.com"])] {
        app.post("/api/workspaces/acme/members")
            .json(json!({ "emails": emails, "role": "member", "send_email": false }))
            .acting_as(&owner)
            .await
            .assert_unprocessable();
    }

    assert_eq!(WorkspaceInvitation::query().count().await.expect("a count"), 0);
}

// GIVEN a plain member of "acme" and an owner of "beta"
// WHEN each asks for a link in "acme"
// THEN the member gets 403 and the other workspace's owner gets 404
// AND no invitation exists
#[laravel::test]
async fn a_link_needs_invite_rights_in_that_workspace(app: Application) {
    let (owner, member, other) = (
        a_user("owner@example.com").await,
        a_user("member@example.com").await,
        a_user("other@example.com").await,
    );
    let workspace = a_workspace(&owner, "acme").await;
    join(&workspace, &member, "member").await;
    a_workspace(&other, "beta").await;
    let body = json!({ "emails": ["new@example.com"], "role": "member", "send_email": false });

    app.post("/api/workspaces/acme/members")
        .json(body.clone())
        .acting_as(&member)
        .await
        .assert_forbidden();
    app.post("/api/workspaces/acme/members")
        .json(body)
        .acting_as(&other)
        .await
        .assert_not_found();

    assert_eq!(WorkspaceInvitation::query().count().await.expect("a count"), 0);
}
