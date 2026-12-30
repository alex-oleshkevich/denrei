use laravel::db;
use laravel::model::update;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::links::{Handed, hand_over, take_back};
use super::versions::{Pick, put_back, version_rows};
use super::{Replaced, ScreenContent, find_mockup, is_used, mockup_by_ref, replace, save, view};
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{Mockup, MockupKind};
use crate::sync::Action;

/// What a use of a variant did. It lies on the version that the use made, so Undo takes back exactly that.
#[derive(Serialize, Deserialize)]
struct UsedVariant {
    variant_id: Uuid,
    saved_version: i32,
    approved_version: Option<i32>,
    handed: Handed,
}

/// Approves the newest version of `first` as the variant's version `number` is. Returns it, if it was not approved.
async fn copy_approval(variant: &Mockup, number: i32, first: &Mockup) -> laravel::Result<Option<i32>> {
    let (workspace_id, variant_id, first_id) = (first.workspace_id, variant.id, first.id);

    db::query!(
        "UPDATE mockup_versions used SET approved_at = chosen.approved_at, approved_by = chosen.approved_by \
         FROM mockup_versions chosen \
         WHERE used.workspace_id = {workspace_id} AND used.mockup_id = {first_id} AND used.approved_at IS NULL \
             AND used.number = (SELECT max(number) FROM mockup_versions WHERE mockup_id = {first_id}) \
             AND chosen.mockup_id = {variant_id} AND chosen.number = {number} \
         RETURNING used.number"
    )
    .scalar::<i32>()
    .await
}

async fn remember(first: &Mockup, used: &UsedVariant) -> laravel::Result<()> {
    let (workspace_id, first_id) = (first.workspace_id, first.id);
    let used = serde_json::to_string(used)?;
    db::query!(
        "UPDATE mockup_versions SET content = content || jsonb_build_object('used', {used}::jsonb) \
         WHERE workspace_id = {workspace_id} AND mockup_id = {first_id} \
             AND number = (SELECT max(number) FROM mockup_versions WHERE mockup_id = {first_id})"
    )
    .statement()
    .await?;

    Ok(())
}

/// The newest use of this variant that was not taken back, and the version that holds it.
async fn last_use(first: &Mockup, variant_id: Uuid) -> laravel::Result<(i32, UsedVariant)> {
    let (workspace_id, first_id) = (first.workspace_id, first.id);
    let variant_id = variant_id.to_string();
    let (number, used) = db::query!(
        "SELECT number, (content->'used')::text FROM mockup_versions \
         WHERE workspace_id = {workspace_id} AND mockup_id = {first_id} \
             AND content->'used'->>'variant_id' = {variant_id} \
         ORDER BY number DESC LIMIT 1"
    )
    .select_as::<(i32, String)>()
    .await?
    .into_iter()
    .next()
    .ok_or_else(|| laravel::abort(404))?;

    Ok((number, serde_json::from_str(&used)?))
}

/// The first screen takes over the design of the variant and keeps its key, with the approval of that design and what
/// named the variant. A variant of a component that screens use stays, so they keep their look.
pub async fn use_variant(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
) -> laravel::Result<Replaced> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut variant = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let first_id = variant.variant_of_id.ok_or_else(|| laravel::abort(404))?;
        let mut first = find_mockup(workspace_id, &first_id.to_string(), scope, false).await?;
        // An approval is of a design, so it goes along only while the variant still looks like it.
        let approved = version_rows(workspace_id, &[variant.id], Pick::Approved)
            .await?
            .into_iter()
            .find(|version| version.is_same)
            .map(|version| version.number);
        let is_needed = variant.kind == MockupKind::Component && is_used(workspace_id, variant.id).await?;
        if !is_needed {
            let deleted_at: Option<Timestamp> = Some(laravel::now().into());
            update!(variant { deleted_at }).await?;
        }
        let content = ScreenContent {
            parts: variant.parts.clone().map(|parts| parts.0),
            html: variant.html.clone(),
        };
        let prompt = format!("Use {}", variant.name);
        let saved_version = replace(&mut first, user_id, content, variant.device, prompt).await?;
        let approved_version = match approved {
            Some(number) => copy_approval(&variant, number, &first).await?,
            None => None,
        };
        let (handed, changes) = hand_over(user_id, &variant, &first, scope).await?;
        let used = UsedVariant {
            variant_id: variant.id,
            saved_version,
            approved_version,
            handed,
        };
        remember(&first, &used).await?;
        save(tx, &mut [&mut first, &mut variant], Action::Update, true, changes).await?;

        Ok(Replaced {
            mockup: view(first).await?,
            saved_version,
        })
    })
    .await
}

/// Undo of `use_variant`: the variant returns, the first screen looks as before, and what named the variant does again.
pub async fn undo_use_variant(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
) -> laravel::Result<Replaced> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let is_trashed = mockup_by_ref(workspace_id, mockup_ref)
            .await?
            .is_some_and(|variant| variant.deleted_at.is_some());
        let mut variant = find_mockup(workspace_id, mockup_ref, scope, is_trashed).await?;
        let first_id = variant.variant_of_id.ok_or_else(|| laravel::abort(404))?;
        let mut first = find_mockup(workspace_id, &first_id.to_string(), scope, false).await?;
        let (number, used) = last_use(&first, variant.id).await?;

        if let Some(approved) = used.approved_version {
            db::query!(
                "UPDATE mockup_versions SET approved_at = NULL, approved_by = NULL \
                 WHERE workspace_id = {workspace_id} AND mockup_id = {first_id} AND number = {approved}"
            )
            .statement()
            .await?;
        }
        let deleted_at: Option<Timestamp> = None;
        update!(variant { deleted_at }).await?;
        let (saved_version, mut changes) = put_back(&mut first, user_id, used.saved_version).await?;
        changes.extend(take_back(user_id, &variant, &first, &used.handed, scope).await?);
        db::query!(
            "UPDATE mockup_versions SET content = content - 'used' \
             WHERE workspace_id = {workspace_id} AND mockup_id = {first_id} AND number = {number}"
        )
        .statement()
        .await?;
        save(tx, &mut [&mut first, &mut variant], Action::Update, true, changes).await?;

        Ok(Replaced {
            mockup: view(first).await?,
            saved_version,
        })
    })
    .await
}
