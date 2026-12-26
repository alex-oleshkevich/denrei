use std::collections::HashMap;

use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::{MockupSummary, MockupView, Replaced, ScreenContent, find_mockup, replace, save, used_component_ids, view};
use crate::actions::agent_sessions::MemberRef;
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{Device, Mockup, MockupKind, Parts, User};
use crate::sync::Action;

const MAX_LISTED_VERSIONS: i64 = 200;

/// The content of a version of a screen of parts: the parts and the own components as they were.
#[derive(Serialize, Deserialize)]
struct Snapshot {
    parts: Parts,
    components: Vec<SavedComponent>,
}

#[derive(Serialize, Deserialize)]
struct SavedComponent {
    mockup_id: Uuid,
    name: String,
    device: Option<Device>,
    parts: Parts,
}

#[derive(db::FromRow)]
pub struct VersionRow {
    pub mockup_id: Uuid,
    pub number: i32,
    prompt: Option<String>,
    created_by: Uuid,
    created_at: Timestamp,
    approved_at: Option<Timestamp>,
    /// Whether the mockup still looks like this version.
    pub is_same: bool,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Pick {
    /// The newest approved version of each mockup.
    Approved,
    /// The newest first.
    All,
}

/// The one place that decides whether a mockup looks like a version.
pub async fn version_rows(workspace_id: Uuid, mockup_ids: &[Uuid], pick: Pick) -> laravel::Result<Vec<VersionRow>> {
    let ids = mockup_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let is_all = pick == Pick::All;
    let limit = if is_all {
        MAX_LISTED_VERSIONS
    } else {
        i64::try_from(mockup_ids.len()).unwrap_or(i64::MAX)
    };

    db::query!(
        "SELECT v.mockup_id, v.number, v.prompt, v.created_by, v.created_at, v.approved_at, \
                (v.content->'parts' IS NOT DISTINCT FROM m.parts AND v.html IS NOT DISTINCT FROM m.html \
                 AND NOT EXISTS ( \
                     SELECT 1 FROM jsonb_array_elements(v.content->'components') saved \
                     LEFT JOIN mockups c ON c.id = (saved->>'mockup_id')::uuid AND c.workspace_id = v.workspace_id \
                         AND c.deleted_at IS NULL \
                     WHERE c.parts IS DISTINCT FROM saved->'parts')) AS is_same \
         FROM mockup_versions v \
         JOIN mockups m ON m.id = v.mockup_id \
         WHERE v.workspace_id = {workspace_id} AND v.mockup_id = ANY(string_to_array({ids}, ',')::uuid[]) \
           AND ({is_all} OR v.number = ( \
               SELECT max(a.number) FROM mockup_versions a \
               WHERE a.mockup_id = v.mockup_id AND a.approved_at IS NOT NULL)) \
         ORDER BY v.mockup_id, v.number DESC \
         LIMIT {limit}"
    )
    .select_as::<VersionRow>()
    .await
}

async fn newest_version(mockup: &Mockup) -> laravel::Result<Option<VersionRow>> {
    let rows = version_rows(mockup.workspace_id, &[mockup.id], Pick::All).await?;

    Ok(rows.into_iter().next())
}

/// Saves what is there now; when nothing changed, the newest version stands for it.
pub async fn write_version(mockup: &Mockup, user_id: Uuid, prompt: Option<String>) -> laravel::Result<i32> {
    let newest = newest_version(mockup).await?;
    if let Some(newest) = newest.as_ref().filter(|newest| newest.is_same) {
        return Ok(newest.number);
    }

    let content = match &mockup.parts {
        Some(parts) => {
            let ids = used_component_ids(mockup.workspace_id, parts).await?;
            let components = Mockup::query()
                .filter(
                    Mockup::workspace_id.eq(mockup.workspace_id)
                        & Mockup::kind.eq(MockupKind::Component)
                        & Mockup::deleted_at.is_null()
                        & Mockup::id.is_in(ids),
                )
                .get()
                .await?
                .into_iter()
                .filter_map(|component| {
                    Some(SavedComponent {
                        mockup_id: component.id,
                        name: component.name,
                        device: component.device,
                        parts: component.parts?.0,
                    })
                })
                .collect();

            Some(serde_json::to_string(&Snapshot {
                parts: parts.0.clone(),
                components,
            })?)
        }
        None => None,
    };
    let number = newest.map_or(1, |newest| newest.number + 1);
    let (workspace_id, mockup_id, html) = (mockup.workspace_id, mockup.id, mockup.html.clone());
    let created_at: Timestamp = laravel::now().into();
    db::query!(
        "INSERT INTO mockup_versions (workspace_id, mockup_id, number, content, html, prompt, created_by, created_at) \
         VALUES ({workspace_id}, {mockup_id}, {number}, {content}::jsonb, {html}, {prompt}, {user_id}, {created_at})"
    )
    .statement()
    .await?;

    Ok(number)
}

#[derive(Serialize)]
pub struct VersionSummary {
    number: i32,
    prompt: Option<String>,
    author: MemberRef,
    created_at: Timestamp,
    approved_at: Option<Timestamp>,
    is_current: bool,
}

async fn version_summaries(rows: Vec<VersionRow>) -> laravel::Result<Vec<VersionSummary>> {
    let names: HashMap<Uuid, String> = User::query()
        .filter(User::id.is_in(rows.iter().map(|row| row.created_by).collect::<Vec<_>>()))
        .get()
        .await?
        .into_iter()
        .map(|user| (user.id, user.name))
        .collect();

    Ok(rows
        .into_iter()
        .map(|row| VersionSummary {
            number: row.number,
            prompt: row.prompt,
            author: MemberRef {
                user_id: row.created_by,
                name: names.get(&row.created_by).cloned().unwrap_or_default(),
            },
            created_at: row.created_at,
            approved_at: row.approved_at,
            is_current: row.is_same,
        })
        .collect())
}

pub async fn list_versions(mockup: &Mockup) -> laravel::Result<Vec<VersionSummary>> {
    version_summaries(version_rows(mockup.workspace_id, &[mockup.id], Pick::All).await?).await
}

async fn find_version(mockup: &Mockup, number: i32) -> laravel::Result<(VersionRow, ScreenContent, Option<Snapshot>)> {
    let (workspace_id, mockup_id) = (mockup.workspace_id, mockup.id);
    let row = version_rows(workspace_id, &[mockup_id], Pick::All)
        .await?
        .into_iter()
        .find(|row| row.number == number)
        .ok_or_else(|| laravel::abort(404))?;
    let (content, html) = db::query!(
        "SELECT content::text, html FROM mockup_versions \
         WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id} AND number = {number}"
    )
    .select_as::<(Option<String>, Option<String>)>()
    .await?
    .into_iter()
    .next()
    .ok_or_else(|| laravel::abort(404))?;
    let snapshot: Option<Snapshot> = content.as_deref().map(serde_json::from_str).transpose()?;
    let screen = ScreenContent {
        parts: snapshot.as_ref().map(|snapshot| snapshot.parts.clone()),
        html,
    };

    Ok((row, screen, snapshot))
}

#[derive(Serialize)]
pub struct VersionView {
    #[serde(flatten)]
    summary: VersionSummary,
    content: ScreenContent,
    components: Vec<MockupView>,
}

/// The components are shown as they were saved, not as they are now.
pub async fn show_version(mockup: &Mockup, number: i32) -> laravel::Result<VersionView> {
    let (row, content, snapshot) = find_version(mockup, number).await?;
    let summary = version_summaries(vec![row]).await?.remove(0);
    let components = snapshot
        .map(|snapshot| snapshot.components)
        .unwrap_or_default()
        .into_iter()
        .map(|component| MockupView {
            summary: MockupSummary {
                mockup_id: component.mockup_id,
                kind: MockupKind::Component,
                key: None,
                name: component.name,
                device: component.device.unwrap_or(Device::Phone),
                plan: None,
                project: None,
                variant_of_id: None,
                source_path: None,
                approved_version: None,
                is_changed_since_approval: false,
                updated_at: summary.created_at,
            },
            content: ScreenContent {
                parts: Some(component.parts),
                html: None,
            },
            comments: Vec::new(),
        })
        .collect();

    Ok(VersionView {
        summary,
        content,
        components,
    })
}

pub async fn save_version(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
) -> laravel::Result<VersionSummary> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        write_version(&mockup, user_id, None).await?;
        save(tx, &mut [&mut mockup], Action::Update, true).await?;

        Ok(list_versions(&mockup).await?.remove(0))
    })
    .await
}

pub async fn restore_version(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    number: i32,
    scope: &ProjectScope,
) -> laravel::Result<Replaced> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let (_, content, _) = find_version(&mockup, number).await?;
        let prompt = format!("Restore version {number}");
        let saved_version = replace(&mut mockup, user_id, content, prompt).await?;
        save(tx, &mut [&mut mockup], Action::Update, true).await?;

        Ok(Replaced {
            mockup: view(mockup).await?,
            saved_version,
        })
    })
    .await
}

/// Taking the approval away clears every version, so no older one comes back as approved.
pub async fn set_approved(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    is_approved: bool,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let mockup_id = mockup.id;
        if is_approved {
            let number = write_version(&mockup, user_id, None).await?;
            let approved_at: Timestamp = laravel::now().into();
            db::query!(
                "UPDATE mockup_versions SET approved_at = {approved_at}, approved_by = {user_id} \
                 WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id} AND number = {number}"
            )
            .statement()
            .await?;
        } else {
            db::query!(
                "UPDATE mockup_versions SET approved_at = NULL, approved_by = NULL \
                 WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id}"
            )
            .statement()
            .await?;
        }
        save(tx, &mut [&mut mockup], Action::Update, true).await?;

        view(mockup).await
    })
    .await
}
