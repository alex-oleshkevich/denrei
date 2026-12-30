use std::collections::HashMap;

use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use super::carry::{Carried, Definition, carry, definitions_of};
use super::code::{CodeComponent, screen_code};
use super::links::name_in_drafts;
use super::{KEY_PREFIX, MockupSummary, MockupView, Replaced, ScreenContent, find_mockup, replace, save, view};
use crate::actions::agent_sessions::MemberRef;
use crate::actions::members::lock_workspace;
use crate::actions::projects::ProjectScope;
use crate::models::{Device, Mockup, MockupKind, Parts, User};
use crate::sync::{Action, Change};

const MAX_LISTED_VERSIONS: i64 = 200;

/// The content of a version: the device, the parts and the own components as they were.
#[derive(Serialize, Deserialize)]
struct Snapshot {
    /// An HTML screen has none. The key must then be absent, as `version_rows` compares it with a column that is null.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    parts: Option<Parts>,
    components: Vec<SavedComponent>,
    #[serde(default)]
    device: Option<Device>,
}

#[derive(Serialize, Deserialize)]
struct SavedComponent {
    mockup_id: Uuid,
    name: String,
    device: Option<Device>,
    parts: Parts,
    #[serde(default)]
    source_path: Option<String>,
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
    /// One version of one mockup, however old.
    Number(i32),
}

/// The one place that decides whether a mockup looks like a version.
pub async fn version_rows(workspace_id: Uuid, mockup_ids: &[Uuid], pick: Pick) -> laravel::Result<Vec<VersionRow>> {
    let ids = mockup_ids.iter().map(Uuid::to_string).collect::<Vec<_>>().join(",");
    let is_all = pick == Pick::All;
    let wanted = match pick {
        Pick::Number(number) => Some(number),
        Pick::Approved | Pick::All => None,
    };
    let limit = if is_all {
        MAX_LISTED_VERSIONS
    } else {
        i64::try_from(mockup_ids.len()).unwrap_or(i64::MAX)
    };

    db::query!(
        "SELECT v.mockup_id, v.number, v.prompt, v.created_by, v.created_at, v.approved_at, \
                (v.content->'parts' IS NOT DISTINCT FROM m.parts AND v.html IS NOT DISTINCT FROM m.html \
                 AND COALESCE(v.content->>'device', m.device) IS NOT DISTINCT FROM m.device \
                 AND NOT EXISTS ( \
                     SELECT 1 FROM jsonb_array_elements(v.content->'components') saved \
                     LEFT JOIN mockups c ON c.id = (saved->>'mockup_id')::uuid AND c.workspace_id = v.workspace_id \
                         AND c.project_id IS NOT DISTINCT FROM m.project_id AND c.deleted_at IS NULL \
                     WHERE c.parts IS DISTINCT FROM saved->'parts')) AS is_same \
         FROM mockup_versions v \
         JOIN mockups m ON m.id = v.mockup_id \
         WHERE v.workspace_id = {workspace_id} AND v.mockup_id = ANY(string_to_array({ids}, ',')::uuid[]) \
           AND ({is_all} OR v.number = COALESCE({wanted}::int, ( \
               SELECT max(a.number) FROM mockup_versions a \
               WHERE a.mockup_id = v.mockup_id AND a.approved_at IS NOT NULL))) \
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

/// The own components that the screen uses, as they are now.
async fn saved_components(mockup: &Mockup) -> laravel::Result<Vec<SavedComponent>> {
    let Some(parts) = &mockup.parts else {
        return Ok(Vec::new());
    };

    Ok(definitions_of(mockup.workspace_id, mockup.project_id, &[&parts.0])
        .await?
        .into_iter()
        .filter_map(|component| {
            Some(SavedComponent {
                mockup_id: component.mockup_id,
                name: component.name,
                device: component.device,
                parts: component.parts?,
                source_path: component.source_path,
            })
        })
        .collect())
}

/// Saves what is there now; when nothing changed, the newest version stands for it.
pub async fn write_version(mockup: &Mockup, user_id: Uuid, prompt: Option<String>) -> laravel::Result<i32> {
    let newest = newest_version(mockup).await?;
    if let Some(newest) = newest.as_ref().filter(|newest| newest.is_same) {
        return Ok(newest.number);
    }

    let components = saved_components(mockup).await?;
    let content = serde_json::to_string(&Snapshot {
        parts: mockup.parts.as_ref().map(|parts| parts.0.clone()),
        components,
        device: mockup.device,
    })?;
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
    let row = version_rows(workspace_id, &[mockup_id], Pick::Number(number))
        .await?
        .into_iter()
        .next()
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
        parts: snapshot.as_ref().and_then(|snapshot| snapshot.parts.clone()),
        html,
    };

    Ok((row, screen, snapshot))
}

#[derive(Serialize)]
pub struct VersionView {
    #[serde(flatten)]
    summary: VersionSummary,
    device: Device,
    content: ScreenContent,
    components: Vec<MockupView>,
}

/// The components are shown as they were saved, not as they are now.
pub async fn show_version(mockup: &Mockup, number: i32) -> laravel::Result<VersionView> {
    let (row, content, snapshot) = find_version(mockup, number).await?;
    let summary = version_summaries(vec![row]).await?.remove(0);
    let device = snapshot
        .as_ref()
        .and_then(|snapshot| snapshot.device)
        .or(mockup.device)
        .unwrap_or(Device::Phone);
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
                source_path: component.source_path,
                approved_version: None,
                is_changed_since_approval: false,
                updated_at: summary.created_at,
            },
            look: None,
            content: ScreenContent {
                parts: Some(component.parts),
                html: None,
            },
            comments: Vec::new(),
        })
        .collect();

    Ok(VersionView {
        summary,
        device,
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
        save(tx, &mut [&mut mockup], Action::Update, true, Vec::new()).await?;

        Ok(list_versions(&mockup).await?.remove(0))
    })
    .await
}

/// The saved look comes back without changing a component that other screens use: where one changed since, the screen
/// gets a copy of the saved one. Returns the version of what was there, and the components that were made.
pub(super) async fn put_back(mockup: &mut Mockup, user_id: Uuid, number: i32) -> laravel::Result<(i32, Vec<Change>)> {
    let (workspace_id, mockup_id) = (mockup.workspace_id, mockup.id);
    let (_, mut content, snapshot) = find_version(mockup, number).await?;
    let device = snapshot.as_ref().and_then(|snapshot| snapshot.device).or(mockup.device);
    let mut carried = Carried::default();
    if let (Some(parts), Some(snapshot)) = (&mut content.parts, snapshot) {
        let definitions = snapshot
            .components
            .into_iter()
            .map(|saved| Definition {
                mockup_id: saved.mockup_id,
                name: saved.name,
                device: saved.device,
                parts: Some(saved.parts),
                html: None,
                source_path: saved.source_path,
                created_by: user_id,
            })
            .collect();
        carried = carry(workspace_id, mockup.project_id, definitions).await?;
        carried.remap(parts);
    }
    // With copies of components the screen looks as approved but is not equal to that version.
    let is_approved_look = !carried.ids.is_empty()
        && version_rows(workspace_id, &[mockup_id], Pick::Approved)
            .await?
            .first()
            .is_some_and(|approved| approved.number == number);
    let prompt = format!("Restore version {number}");
    let saved_version = replace(mockup, user_id, content, device, prompt).await?;
    if is_approved_look {
        db::query!(
            "UPDATE mockup_versions restored \
             SET approved_at = approved.approved_at, approved_by = approved.approved_by \
             FROM mockup_versions approved \
             WHERE restored.workspace_id = {workspace_id} AND restored.mockup_id = {mockup_id} \
                 AND restored.number = (SELECT max(number) FROM mockup_versions WHERE mockup_id = {mockup_id}) \
                 AND approved.mockup_id = {mockup_id} AND approved.number = {number}"
        )
        .statement()
        .await?;
    }

    Ok((saved_version, carried.changes))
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
        let (saved_version, changes) = put_back(&mut mockup, user_id, number).await?;
        save(tx, &mut [&mut mockup], Action::Update, true, changes).await?;

        Ok(Replaced {
            mockup: view(mockup).await?,
            saved_version,
        })
    })
    .await
}

/// Approves what is there now and names the screen in the criteria of the chosen draft issues, all or nothing.
pub async fn approve(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    draft_ids: &[Uuid],
    dropped_ids: &[Uuid],
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let mockup_id = mockup.id;
        let number = write_version(&mockup, user_id, None).await?;
        let approved_at: Timestamp = laravel::now().into();
        db::query!(
            "UPDATE mockup_versions SET approved_at = {approved_at}, approved_by = {user_id} \
             WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id} AND number = {number}"
        )
        .statement()
        .await?;
        let changes = name_in_drafts(&mockup, draft_ids, Some(dropped_ids)).await?;
        save(tx, &mut [&mut mockup], Action::Update, true, changes).await?;

        view(mockup).await
    })
    .await
}

/// Taking the approval away clears every version, so no older one comes back as approved.
pub async fn unapprove(workspace_id: Uuid, mockup_ref: &str, scope: &ProjectScope) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let mockup_id = mockup.id;
        db::query!(
            "UPDATE mockup_versions SET approved_at = NULL, approved_by = NULL \
             WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id}"
        )
        .statement()
        .await?;
        let changes = name_in_drafts(&mockup, &[], None).await?;
        save(tx, &mut [&mut mockup], Action::Update, true, changes).await?;

        view(mockup).await
    })
    .await
}

/// A version names components by id too, and it is compared with the screen as stored.
pub(super) async fn remap_versions(mockup: &Mockup, ids: &HashMap<Uuid, Uuid>) -> laravel::Result<()> {
    let (workspace_id, mockup_id) = (mockup.workspace_id, mockup.id);
    for (old_id, new_id) in ids {
        let (old_id, new_id) = (old_id.to_string(), new_id.to_string());
        db::query!(
            "UPDATE mockup_versions SET content = replace(content::text, {old_id}, {new_id})::jsonb \
             WHERE workspace_id = {workspace_id} AND mockup_id = {mockup_id}"
        )
        .statement()
        .await?;
    }

    Ok(())
}

#[derive(Serialize)]
struct BuildComponent {
    name: String,
    source_path: Option<String>,
    /// The design of a component that has no file in the repository.
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
}

/// What an agent builds a screen from.
#[derive(Serialize)]
pub struct Build {
    approved_version: Option<i32>,
    device: Device,
    code: String,
    components: Vec<BuildComponent>,
    note: &'static str,
}

/// The newest approved version as short code, which later edits do not change; without one, the live screen.
pub async fn build_of(mockup: &Mockup) -> laravel::Result<Build> {
    let approved = version_rows(mockup.workspace_id, &[mockup.id], Pick::Approved)
        .await?
        .into_iter()
        .next();
    let (content, components, device) = match &approved {
        Some(approved) => {
            let (_, content, snapshot) = find_version(mockup, approved.number).await?;
            let device = snapshot.as_ref().and_then(|snapshot| snapshot.device);
            let components = snapshot.map(|snapshot| snapshot.components).unwrap_or_default();
            (content, components, device.or(mockup.device))
        }
        None => {
            let content = ScreenContent {
                parts: mockup.parts.as_ref().map(|parts| parts.0.clone()),
                html: mockup.html.clone(),
            };
            (content, saved_components(mockup).await?, mockup.device)
        }
    };

    let opens_ids = content
        .parts
        .iter()
        .chain(components.iter().map(|component| &component.parts))
        .flat_map(|parts| parts.values())
        .filter_map(|part| part.opens_id)
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let workspace_id = mockup.workspace_id;
    let keys: HashMap<Uuid, String> = db::query!(
        "SELECT id, number FROM mockups WHERE workspace_id = {workspace_id} \
         AND id = ANY(string_to_array({opens_ids}, ',')::uuid[]) AND number IS NOT NULL"
    )
    .select_as::<(Uuid, i32)>()
    .await?
    .into_iter()
    .map(|(id, number)| (id, format!("{KEY_PREFIX}{number}")))
    .collect();
    let in_code: Vec<CodeComponent> = components
        .iter()
        .map(|component| CodeComponent {
            mockup_id: component.mockup_id,
            name: &component.name,
            parts: &component.parts,
        })
        .collect();
    let code = match &content.parts {
        Some(parts) => screen_code(parts, &in_code, &keys),
        None => content.html.clone().unwrap_or_default(),
    };
    let built: Vec<BuildComponent> = components
        .iter()
        .map(|component| BuildComponent {
            name: component.name.clone(),
            source_path: component.source_path.clone(),
            code: component
                .source_path
                .is_none()
                .then(|| screen_code(&component.parts, &in_code, &keys)),
        })
        .collect();
    let note = match &approved {
        Some(approved) if approved.is_same => "`code` is the approved design, and the screen still looks like it.",
        Some(_) => {
            "Build `code`: it is the approved version. The screen changed since, and those changes are not approved."
        }
        None => "Nothing is approved yet: `code` shows the live screen, which is not an approved design.",
    };

    Ok(Build {
        approved_version: approved.map(|approved| approved.number),
        device: device.unwrap_or(Device::Phone),
        code,
        components: built,
        note,
    })
}
