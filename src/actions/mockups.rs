mod carry;
pub mod catalog;
mod code;
pub mod comments;
pub mod links;
pub mod parts;
pub mod variants;
pub mod versions;

use std::collections::{HashMap, HashSet};

use laravel::db::{self, Json, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use self::carry::{Carried, carry, definitions_of};
use self::comments::{CommentView, comments_of};
use self::links::{MockupIssue, issues_of};
use self::parts::{PartEdit, own_id};
use self::versions::{Pick, remap_versions, version_rows, write_version};
use crate::actions::members::lock_workspace;
use crate::actions::plans::find_plan;
use crate::actions::projects::{ProjectScope, ensure_project, projects_by_id};
use crate::models::{Device, Mockup, MockupHead, MockupKind, PartPlace, Parts, Plan};
use crate::rules::is_hidden;
use crate::sync::{Action, Change, record_change};

const MAX_LISTED_MOCKUPS: u64 = 1000;
const MAX_HTML_BYTES: usize = 512_000;
// The check of the `parts` column.
const MAX_PARTS_BYTES: i32 = 1_048_576;
const MAX_VARIANTS: usize = 25;
const MAX_PREVIEWS: usize = 48;
const LETTERS: u8 = 26;
const MAX_NAME_CHARS: usize = 255;
const MAX_SOURCE_PATH_CHARS: usize = 1024;
const KEY_PREFIX: &str = "MCK-";

#[derive(Serialize, Deserialize)]
pub struct ScreenContent {
    pub parts: Option<Parts>,
    pub html: Option<String>,
}

#[derive(Serialize)]
struct PlanRef {
    plan_id: Uuid,
    title: String,
}

#[derive(Serialize)]
struct ProjectRef {
    project_id: Uuid,
    key: String,
    name: String,
}

#[derive(Serialize)]
pub struct MockupSummary {
    mockup_id: Uuid,
    kind: MockupKind,
    key: Option<String>,
    name: String,
    device: Device,
    plan: Option<PlanRef>,
    project: Option<ProjectRef>,
    variant_of_id: Option<Uuid>,
    source_path: Option<String>,
    approved_version: Option<i32>,
    is_changed_since_approval: bool,
    updated_at: Timestamp,
}

#[derive(Serialize)]
pub struct MockupView {
    #[serde(flatten)]
    summary: MockupSummary,
    /// The board sends it back with Undo. A saved component of a version has none.
    #[serde(skip_serializing_if = "Option::is_none")]
    look: Option<String>,
    content: ScreenContent,
    comments: Vec<CommentView>,
}

impl MockupView {
    pub fn mockup_id(&self) -> Uuid {
        self.summary.mockup_id
    }
}

/// One screen with the components it can use and the other screens of its group.
#[derive(Serialize)]
pub struct MockupPage {
    #[serde(flatten)]
    mockup: MockupView,
    components: Vec<MockupView>,
    variants: Vec<MockupView>,
    /// The issues that are built from this screen.
    issues: Vec<MockupIssue>,
}

#[derive(Serialize)]
struct Preview {
    mockup_id: Uuid,
    content: ScreenContent,
}

/// What the thumbnails of many screens draw, in one reply.
#[derive(Serialize)]
pub struct Previews {
    screens: Vec<Preview>,
    components: Vec<MockupView>,
}

#[derive(Serialize)]
pub struct Edited {
    #[serde(flatten)]
    mockup: MockupView,
    /// The screen that a part came from.
    #[serde(skip_serializing_if = "Option::is_none")]
    from: Option<MockupView>,
    /// The id that a moved part has on this screen.
    #[serde(skip_serializing_if = "Option::is_none")]
    part_id: Option<String>,
    /// Something that was to be removed stays, as it was filled since.
    is_kept: bool,
    /// The tab that made the change shows it already and skips the reload of this sync.
    sync_id: i64,
}

#[derive(Serialize)]
pub struct Replaced {
    #[serde(flatten)]
    mockup: MockupView,
    saved_version: i32,
}

async fn summaries(workspace_id: Uuid, heads: Vec<MockupHead>) -> laravel::Result<Vec<MockupSummary>> {
    let ids: Vec<Uuid> = heads.iter().map(|head| head.id).collect();
    let approved: HashMap<Uuid, (i32, bool)> = version_rows(workspace_id, &ids, Pick::Approved)
        .await?
        .into_iter()
        .map(|row| (row.mockup_id, (row.number, !row.is_same)))
        .collect();
    let plans: HashMap<Uuid, String> = Plan::query()
        .filter(
            Plan::workspace_id.eq(workspace_id)
                & Plan::id.is_in(heads.iter().filter_map(|head| head.plan_id).collect::<Vec<_>>())
                & Plan::deleted_at.is_null(),
        )
        .get()
        .await?
        .into_iter()
        .map(|plan| (plan.id, plan.title))
        .collect();
    let projects = projects_by_id(workspace_id, heads.iter().filter_map(|head| head.project_id).collect()).await?;

    Ok(heads
        .into_iter()
        .map(|head| {
            let approval = approved.get(&head.id);

            MockupSummary {
                mockup_id: head.id,
                kind: head.kind,
                key: head.number.map(|number| format!("{KEY_PREFIX}{number}")),
                name: head.name,
                device: head.device.unwrap_or(Device::Phone),
                plan: head.plan_id.and_then(|plan_id| {
                    let title = plans.get(&plan_id)?.clone();

                    Some(PlanRef { plan_id, title })
                }),
                project: head
                    .project_id
                    .and_then(|id| projects.get(&id))
                    .map(|project| ProjectRef {
                        project_id: project.id,
                        key: project.key.clone(),
                        name: project.name.clone(),
                    }),
                variant_of_id: head.variant_of_id,
                source_path: head.source_path,
                approved_version: approval.map(|(number, _)| *number),
                is_changed_since_approval: approval.is_some_and(|(_, is_changed)| *is_changed),
                updated_at: head.updated_at,
            }
        })
        .collect())
}

/// Stands for the name, the device and the content of a mockup, so two of them can be compared without the content.
fn look_of(mockup: &Mockup) -> laravel::Result<String> {
    let parts = mockup.parts.as_ref().map(|parts| &parts.0);
    let shown = serde_json::to_vec(&(&mockup.name, mockup.device, parts, &mockup.html))?;

    Ok(hex::encode(Sha256::digest(shown)))
}

pub async fn looks_of(workspace_id: Uuid, mockup_ids: Vec<Uuid>) -> laravel::Result<HashMap<Uuid, String>> {
    if mockup_ids.is_empty() {
        return Ok(HashMap::new());
    }

    Mockup::query()
        .filter(Mockup::workspace_id.eq(workspace_id) & Mockup::id.is_in(mockup_ids))
        .get()
        .await?
        .iter()
        .map(|mockup| Ok((mockup.id, look_of(mockup)?)))
        .collect()
}

pub async fn views(workspace_id: Uuid, mockups: Vec<Mockup>) -> laravel::Result<Vec<MockupView>> {
    let mut comments = comments_of(workspace_id, &mockups).await?;
    let summaries = summaries(workspace_id, mockups.iter().map(MockupHead::from).collect()).await?;

    summaries
        .into_iter()
        .zip(mockups)
        .map(|(summary, mockup)| {
            Ok(MockupView {
                look: Some(look_of(&mockup)?),
                comments: comments.remove(&mockup.id).unwrap_or_default(),
                content: ScreenContent {
                    parts: mockup.parts.map(|parts| parts.0),
                    html: mockup.html,
                },
                summary,
            })
        })
        .collect()
}

pub async fn view(mockup: Mockup) -> laravel::Result<MockupView> {
    Ok(views(mockup.workspace_id, vec![mockup]).await?.remove(0))
}

/// By id or key, the trashed ones too.
pub async fn mockup_by_ref(workspace_id: Uuid, mockup_ref: &str) -> laravel::Result<Option<Mockup>> {
    let named = match mockup_ref.parse::<Uuid>() {
        Ok(id) => Mockup::id.eq(id),
        Err(_) => {
            let number = mockup_ref
                .strip_prefix(KEY_PREFIX)
                .and_then(|number| number.parse::<i32>().ok());
            let Some(number) = number else {
                return Ok(None);
            };

            Mockup::number.eq(number)
        }
    };

    Mockup::first_where(Mockup::workspace_id.eq(workspace_id) & named).await
}

/// Of these plans, those that the key may see. A screen of another one is closed to it, on every read.
async fn open_plan_ids(
    workspace_id: Uuid,
    plan_ids: Vec<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<HashSet<Uuid>> {
    if *scope == ProjectScope::All {
        return Ok(plan_ids.into_iter().collect());
    }

    Ok(Plan::query()
        .filter(Plan::workspace_id.eq(workspace_id) & Plan::id.is_in(plan_ids))
        .get()
        .await?
        .into_iter()
        .filter(|plan| scope.allows_home(plan.project_id))
        .map(|plan| plan.id)
        .collect())
}

/// A mockup the key may not see answers like one that does not exist.
pub async fn find_mockup(
    workspace_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
    is_trashed: bool,
) -> laravel::Result<Mockup> {
    let mockup = mockup_by_ref(workspace_id, mockup_ref)
        .await?
        .filter(|mockup| mockup.deleted_at.is_some() == is_trashed && scope.allows_home(mockup.project_id))
        .ok_or_else(|| laravel::abort(404))?;
    let open = open_plan_ids(workspace_id, mockup.plan_id.into_iter().collect(), scope).await?;
    if mockup.plan_id.is_some_and(|plan_id| !open.contains(&plan_id)) {
        return Err(laravel::abort(404));
    }

    Ok(mockup)
}

pub async fn components_of(workspace_id: Uuid, project_id: Option<Uuid>) -> laravel::Result<Vec<Mockup>> {
    let in_project = match project_id {
        Some(project_id) => Mockup::project_id.eq(project_id),
        None => Mockup::project_id.is_null(),
    };

    Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id)
                & Mockup::kind.eq(MockupKind::Component)
                & Mockup::deleted_at.is_null()
                & in_project,
        )
        .order_by(Mockup::name.asc())
        .order_by(Mockup::id.asc())
        .limit(MAX_LISTED_MOCKUPS)
        .get()
        .await
}

pub async fn list_mockups(workspace_id: Uuid, scope: &ProjectScope) -> laravel::Result<Vec<MockupSummary>> {
    screen_list(workspace_id, scope, None).await
}

/// The screens of a plan without their parts.
pub async fn plan_screens(plan: &Plan, scope: &ProjectScope) -> laravel::Result<Vec<MockupSummary>> {
    screen_list(plan.workspace_id, scope, Some(plan.id)).await
}

fn project_filter(scope: &ProjectScope) -> Option<db::Condition> {
    match scope {
        ProjectScope::NoProject => Some(Mockup::project_id.is_null()),
        _ => scope.project_ids().map(|ids| Mockup::project_id.is_in(ids)),
    }
}

async fn screen_list(
    workspace_id: Uuid,
    scope: &ProjectScope,
    plan_id: Option<Uuid>,
) -> laravel::Result<Vec<MockupSummary>> {
    let mut heads: Vec<MockupHead> = db::table("mockups")
        .filter(
            Mockup::workspace_id.eq(workspace_id) & Mockup::kind.eq(MockupKind::Screen) & Mockup::deleted_at.is_null(),
        )
        .filter(project_filter(scope))
        .filter(plan_id.map(|plan_id| Mockup::plan_id.eq(plan_id)))
        .select([
            "id",
            "project_id",
            "plan_id",
            "kind",
            "number",
            "name",
            "device",
            "source_path",
            "variant_of_id",
            "updated_at",
        ])
        .order_by(Mockup::updated_at.desc())
        .order_by(Mockup::id.desc())
        .limit(MAX_LISTED_MOCKUPS)
        .get()
        .await?;
    let plan_ids = heads.iter().filter_map(|head| head.plan_id).collect();
    let open = open_plan_ids(workspace_id, plan_ids, scope).await?;
    heads.retain(|head| head.plan_id.is_none_or(|plan_id| open.contains(&plan_id)));

    summaries(workspace_id, heads).await
}

/// The screens of a plan, and the components of its project.
pub async fn plan_mockups(plan: &Plan, scope: &ProjectScope) -> laravel::Result<Vec<MockupView>> {
    let mut mockups = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(plan.workspace_id)
                & Mockup::plan_id.eq(plan.id)
                & Mockup::kind.eq(MockupKind::Screen)
                & Mockup::deleted_at.is_null(),
        )
        .filter(project_filter(scope))
        .order_by(Mockup::created_at.asc())
        .order_by(Mockup::id.asc())
        .limit(MAX_LISTED_MOCKUPS)
        .get()
        .await?;
    mockups.extend(components_of(plan.workspace_id, plan.project_id).await?);

    views(plan.workspace_id, mockups).await
}

pub async fn mockup_page(mockup: Mockup, scope: &ProjectScope) -> laravel::Result<MockupPage> {
    let workspace_id = mockup.workspace_id;
    let root_id = mockup.variant_of_id.unwrap_or(mockup.id);
    let variants = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id)
                & (Mockup::id.eq(root_id) | Mockup::variant_of_id.eq(root_id))
                & Mockup::id.ne(mockup.id)
                & Mockup::deleted_at.is_null(),
        )
        .order_by(Mockup::created_at.asc())
        .order_by(Mockup::id.asc())
        .get()
        .await?;
    let components = components_of(workspace_id, mockup.project_id).await?;
    let issues = issues_of(&mockup, scope).await?;
    let variant_count = variants.len();

    let mut all = vec![mockup];
    all.extend(variants);
    all.extend(components);
    let mut all = views(workspace_id, all).await?.into_iter();
    let mockup = all.next().ok_or_else(|| laravel::abort(404))?;
    let variants = all.by_ref().take(variant_count).collect();

    Ok(MockupPage {
        mockup,
        variants,
        components: all.collect(),
        issues,
    })
}

pub async fn previews(workspace_id: Uuid, mockup_ids: Vec<Uuid>, scope: &ProjectScope) -> laravel::Result<Previews> {
    if mockup_ids.len() > MAX_PREVIEWS {
        invalid!(ids => "Ask for at most 48 screens at once.");
    }
    let mut screens = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id)
                & Mockup::kind.eq(MockupKind::Screen)
                & Mockup::deleted_at.is_null()
                & Mockup::id.is_in(mockup_ids),
        )
        .filter(project_filter(scope))
        .get()
        .await?;
    let plan_ids = screens.iter().filter_map(|screen| screen.plan_id).collect();
    let open = open_plan_ids(workspace_id, plan_ids, scope).await?;
    screens.retain(|screen| screen.plan_id.is_none_or(|plan_id| open.contains(&plan_id)));

    let project_ids: HashSet<Option<Uuid>> = screens.iter().map(|screen| screen.project_id).collect();
    let mut components = Vec::new();
    for project_id in project_ids {
        components.extend(components_of(workspace_id, project_id).await?);
    }

    Ok(Previews {
        components: views(workspace_id, components).await?,
        screens: screens
            .into_iter()
            .map(|screen| Preview {
                mockup_id: screen.id,
                content: ScreenContent {
                    parts: screen.parts.map(|parts| parts.0),
                    html: screen.html,
                },
            })
            .collect(),
    })
}

/// The last step of every write: the plans count as changed and open tabs hear about it. Returns the sync id.
async fn save(
    tx: &mut Transaction<'_>,
    mockups: &mut [&mut Mockup],
    action: Action,
    has_versions: bool,
    mut changes: Vec<Change>,
) -> laravel::Result<i64> {
    let mut plan_ids = Vec::new();
    for mockup in mockups.iter_mut() {
        update!(mockup {
            updated_at: laravel::now()
        })
        .await?;
        changes.push(Change {
            model: "mockups",
            id: mockup.id,
            action,
        });
        if has_versions {
            changes.push(Change {
                model: "mockup_versions",
                id: mockup.id,
                action: Action::Update,
            });
        }
        plan_ids.extend(mockup.plan_id);
    }

    plan_ids.sort_unstable();
    plan_ids.dedup();
    if !plan_ids.is_empty() {
        let now: Timestamp = laravel::now().into();
        Plan::query()
            .filter(Plan::id.is_in(plan_ids))
            .update()
            .updated_at(now)
            .await?;
    }
    let workspace_id = mockups.first().map(|mockup| mockup.workspace_id).unwrap_or_default();

    record_change(tx, workspace_id, &changes).await
}

/// The components that the parts use, also through other components of the same project.
async fn used_component_ids(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    screens: &[&Parts],
) -> laravel::Result<Vec<Uuid>> {
    let direct: Vec<String> = screens
        .iter()
        .flat_map(|parts| parts.values())
        .filter_map(|part| own_id(&part.kind))
        .map(|id| id.to_string())
        .collect();
    if direct.is_empty() {
        return Ok(Vec::new());
    }
    let direct = direct.join(",");

    let rows = db::query!(
        "WITH RECURSIVE used(id) AS ( \
             SELECT unnest(string_to_array({direct}, ',')::uuid[]) \
             UNION \
             SELECT substring(part.value->>'type' FROM 5)::uuid FROM used u \
             JOIN mockups m ON m.id = u.id AND m.workspace_id = {workspace_id} AND m.kind = 'component' \
                 AND m.project_id IS NOT DISTINCT FROM {project_id} \
             CROSS JOIN jsonb_each(m.parts) part \
             WHERE part.value->>'type' LIKE 'own:%') \
         SELECT id FROM used"
    )
    .select_as::<(Uuid,)>()
    .await?;

    Ok(rows.into_iter().map(|(id,)| id).collect())
}

/// Whether the parts of another screen or component name this component.
pub(crate) async fn is_used(workspace_id: Uuid, component_id: Uuid) -> laravel::Result<bool> {
    let kind = format!("own:{component_id}");

    Ok(db::query!(
        "SELECT EXISTS ( \
             SELECT 1 FROM mockups m CROSS JOIN jsonb_each(m.parts) part \
             WHERE m.workspace_id = {workspace_id} AND m.deleted_at IS NULL AND m.id <> {component_id} \
               AND part.value->>'type' = {kind})"
    )
    .scalar::<bool>()
    .await?
    .unwrap_or_default())
}

/// What `parts` must pass before it becomes the content of this mockup.
async fn ensure_storable(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    mockup_id: Uuid,
    kind: MockupKind,
    value: &Parts,
) -> laravel::Result<()> {
    if let Err(message) = parts::validate(value) {
        invalid!(edits => message);
    }
    if kind == MockupKind::Component
        && used_component_ids(workspace_id, project_id, &[value])
            .await?
            .contains(&mockup_id)
    {
        invalid!(edits => "A component cannot contain itself.");
    }
    // Only Postgres knows how long it writes the value.
    let json = serde_json::to_string(value)?;
    let bytes = db::query!("SELECT octet_length(({json}::jsonb)::text)")
        .scalar::<i32>()
        .await?;
    if bytes.is_some_and(|bytes| bytes > MAX_PARTS_BYTES) {
        invalid!(edits => "This screen is too large. Remove some parts or shorten its texts.");
    }

    Ok(())
}

/// A part opens only a screen that the person can see.
async fn ensure_screens(
    workspace_id: Uuid,
    opens_ids: impl Iterator<Item = Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let wanted: HashSet<Uuid> = opens_ids.collect();
    if wanted.is_empty() {
        return Ok(());
    }
    // A screen in the trash counts, so Undo can bring back a part that opens it.
    let found = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id)
                & Mockup::kind.eq(MockupKind::Screen)
                & Mockup::id.is_in(wanted.iter().copied().collect::<Vec<_>>()),
        )
        .filter(project_filter(scope))
        .count()
        .await?;
    if usize::try_from(found).unwrap_or_default() != wanted.len() {
        invalid!(edits => "A part can open only a screen of this workspace.");
    }

    Ok(())
}

async fn component_named(workspace_id: Uuid, project_id: Option<Uuid>, name: &str) -> laravel::Result<Option<Mockup>> {
    let in_project = match project_id {
        Some(project_id) => Mockup::project_id.eq(project_id),
        None => Mockup::project_id.is_null(),
    };

    Mockup::first_where(
        Mockup::workspace_id.eq(workspace_id)
            & Mockup::kind.eq(MockupKind::Component)
            & Mockup::name.eq(name)
            & in_project,
    )
    .await
}

/// A component has a unique name in its project; one in the trash keeps its name.
async fn ensure_free_name(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> laravel::Result<()> {
    let holder = component_named(workspace_id, project_id, name).await?;
    if holder.is_some_and(|holder| Some(holder.id) != except) {
        invalid!(name => "A component with this name already exists or is in the trash.");
    }

    Ok(())
}

async fn next_number(workspace_id: Uuid, kind: MockupKind) -> laravel::Result<Option<i32>> {
    if kind == MockupKind::Component {
        return Ok(None);
    }

    db::query!(
        "UPDATE workspaces SET next_mockup_number = next_mockup_number + 1 WHERE id = {workspace_id} \
         RETURNING next_mockup_number - 1"
    )
    .scalar::<i32>()
    .await
}

#[derive(Deserialize)]
pub struct NewMockup {
    #[serde(default)]
    pub kind: MockupKind,
    pub name: String,
    pub device: Device,
    pub content: ScreenContent,
    pub project_id: Option<Uuid>,
    pub source_path: Option<String>,
}

impl NewMockup {
    /// The name trimmed; a name or a path that is not allowed is refused.
    pub fn checked(mut self) -> laravel::Result<Self> {
        self.name = self.name.trim().to_owned();
        if self.name.is_empty() || self.name.chars().count() > MAX_NAME_CHARS || self.name.chars().any(is_hidden) {
            invalid!(name => "Give a name of at most 255 characters.");
        }
        if let Some(path) = &self.source_path
            && (path.chars().count() > MAX_SOURCE_PATH_CHARS || path.chars().any(is_hidden))
        {
            invalid!(source_path => "The source path is not allowed.");
        }

        Ok(self)
    }
}

pub async fn create_mockup(
    workspace_id: Uuid,
    user_id: Uuid,
    plan_id: Option<Uuid>,
    input: NewMockup,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    let id = laravel::str::uuid();

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        // What is made on a plan belongs to the plan's project, whatever the request says.
        let project_id = match plan_id {
            Some(plan_id) => find_plan(workspace_id, plan_id, scope, false).await?.project_id,
            None if scope.allows_home(input.project_id) => input.project_id,
            None => return Err(laravel::abort(404)),
        };
        if let Some(project_id) = project_id {
            ensure_project(workspace_id, project_id).await?;
        }
        match (&input.content.parts, &input.content.html) {
            (Some(value), None) => {
                let opens_ids = value.values().filter_map(|part| part.opens_id);
                ensure_screens(workspace_id, opens_ids, scope).await?;
                ensure_storable(workspace_id, project_id, id, input.kind, value).await?;
            }
            (None, Some(html)) if html.len() <= MAX_HTML_BYTES => {}
            (None, Some(_)) => invalid!(content => "The HTML is larger than 500 KB."),
            _ => invalid!(content => "Send either parts or HTML."),
        }
        let is_component = input.kind == MockupKind::Component;
        if is_component {
            ensure_free_name(workspace_id, project_id, &input.name, None).await?;
        }

        let mut mockup = create!(Mockup {
            id,
            workspace_id,
            project_id,
            // A component belongs to the project, so it has no plan.
            plan_id: plan_id.filter(|_| !is_component),
            kind: input.kind,
            number: next_number(workspace_id, input.kind).await?,
            name: input.name.clone(),
            device: Some(input.device),
            parts: input.content.parts.clone().map(Json),
            html: input.content.html.clone(),
            source_path: input.source_path.clone(),
            created_by: user_id,
        })
        .await?;
        save(tx, &mut [&mut mockup], Action::Insert, false, Vec::new()).await?;

        view(mockup).await
    })
    .await
}

pub async fn change_mockup(
    workspace_id: Uuid,
    mockup_ref: &str,
    name: Option<String>,
    device: Option<Device>,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        if let Some(name) = name {
            if mockup.kind == MockupKind::Component {
                ensure_free_name(workspace_id, mockup.project_id, &name, Some(mockup.id)).await?;
            }
            update!(mockup { name }).await?;
        }
        if let Some(device) = device {
            update!(mockup { device: Some(device) }).await?;
        }
        save(tx, &mut [&mut mockup], Action::Update, false, Vec::new()).await?;

        view(mockup).await
    })
    .await
}

pub async fn set_mockup_deleted(
    workspace_id: Uuid,
    mockup_ref: &str,
    is_deleted: bool,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, !is_deleted).await?;
        let deleted_at: Option<Timestamp> = is_deleted.then(|| laravel::now().into());
        update!(mockup { deleted_at }).await?;
        let action = if is_deleted { Action::Delete } else { Action::Insert };
        save(tx, &mut [&mut mockup], action, false, Vec::new()).await?;

        view(mockup).await
    })
    .await
}

fn parts_of(mockup: &Mockup) -> laravel::Result<Parts> {
    let Some(Json(value)) = mockup.parts.clone() else {
        invalid!(edits => "An HTML screen has no parts.");
    };

    Ok(value)
}

pub(crate) async fn store_parts(mockup: &mut Mockup, value: Parts) -> laravel::Result<()> {
    ensure_storable(mockup.workspace_id, mockup.project_id, mockup.id, mockup.kind, &value).await?;
    let revision = mockup.revision + 1;
    update!(mockup {
        parts: Some(Json(value)),
        revision,
    })
    .await?;

    Ok(())
}

/// A part of another screen and where it goes. Only its id is sent, so what the other screen holds now moves.
#[derive(Deserialize)]
pub struct PartMove {
    mockup_id: Uuid,
    part_id: String,
    place: PartPlace,
    /// Changes of the screen that the part leaves, made after it left.
    #[serde(default)]
    edits: Vec<PartEdit>,
}

/// `from` moves a part of a second screen here, in the same transaction, after `edits`.
pub async fn edit_mockup(
    workspace_id: Uuid,
    mockup_ref: &str,
    edits: Vec<PartEdit>,
    from: Option<PartMove>,
    scope: &ProjectScope,
) -> laravel::Result<Edited> {
    let tidying = from.as_ref().map_or(&[][..], |from| &from.edits);
    if edits.len() + tidying.len() > parts::MAX_EDITS {
        invalid!(edits => "Send at most 300 changes at once.");
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let opens_ids = edits.iter().chain(tidying).filter_map(PartEdit::opens_id);
        ensure_screens(workspace_id, opens_ids, scope).await?;
        let mut value = parts_of(&mockup)?;
        let mut is_kept = match parts::apply(&mut value, &edits) {
            Ok(is_kept) => is_kept,
            Err(message) => invalid!(edits => message),
        };
        let Some(from) = &from else {
            store_parts(&mut mockup, value).await?;
            let sync_id = save(tx, &mut [&mut mockup], Action::Update, false, Vec::new()).await?;

            return Ok(Edited {
                mockup: view(mockup).await?,
                from: None,
                part_id: None,
                is_kept,
                sync_id,
            });
        };

        let mut source = find_mockup(workspace_id, &from.mockup_id.to_string(), scope, false).await?;
        if source.id == mockup.id {
            invalid!(edits => "Send the changes of one screen in one list.");
        }
        let mut source_value = parts_of(&source)?;
        let part_id = match parts::take(&mut value, &mut source_value, &from.part_id, from.place.clone()) {
            Ok(part_id) => part_id,
            Err(message) => invalid!(edits => message),
        };
        match parts::apply(&mut source_value, tidying) {
            Ok(is_left) => is_kept |= is_left,
            Err(message) => invalid!(edits => message),
        }
        store_parts(&mut mockup, value).await?;
        store_parts(&mut source, source_value).await?;
        let sync_id = save(tx, &mut [&mut mockup, &mut source], Action::Update, false, Vec::new()).await?;
        let mut both = views(workspace_id, vec![mockup, source]).await?.into_iter();

        Ok(Edited {
            mockup: both.next().ok_or_else(|| laravel::abort(404))?,
            from: both.next(),
            part_id: Some(part_id),
            is_kept,
            sync_id,
        })
    })
    .await
}

fn shortened(name: &str, suffix: &str) -> String {
    let kept: String = name.chars().take(MAX_NAME_CHARS - suffix.chars().count()).collect();

    kept + suffix
}

/// The first screen counts as A, so the first variant is B.
fn variant_suffix(index: usize) -> String {
    match u8::try_from(index) {
        Ok(index) if index < LETTERS => format!(" {}", char::from(b'A' + index)),
        _ => format!(" {}", index + 1),
    }
}

pub enum CopyAs {
    /// A screen of its own, in the given plan or the plan of the first one.
    Duplicate {
        plan_id: Option<Uuid>,
    },
    Variant,
}

pub async fn copy_mockup(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    copy_as: CopyAs,
    scope: &ProjectScope,
) -> laravel::Result<MockupView> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let source = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let (mut plan_id, mut project_id) = (source.plan_id, source.project_id);
        let (name, variant_of_id) = match copy_as {
            CopyAs::Duplicate { plan_id: target } => {
                if let Some(target) = target {
                    let plan = find_plan(workspace_id, target, scope, false).await?;
                    if source.kind == MockupKind::Component {
                        invalid!(plan_id => "A component belongs to its project, not to a plan.");
                    }
                    (plan_id, project_id) = (Some(plan.id), plan.project_id);
                }

                (shortened(&source.name, " copy"), None)
            }
            CopyAs::Variant => {
                let root_id = source.variant_of_id.unwrap_or(source.id);
                let group = Mockup::query()
                    .filter(
                        Mockup::workspace_id.eq(workspace_id)
                            & (Mockup::id.eq(root_id) | Mockup::variant_of_id.eq(root_id))
                            & Mockup::deleted_at.is_null(),
                    )
                    .get()
                    .await?;
                if group.len() > MAX_VARIANTS {
                    invalid!(name => "A screen can have at most 25 variants.");
                }
                let root_name = group
                    .iter()
                    .find(|other| other.id == root_id)
                    .map_or(&source.name, |root| &root.name);
                let mut index = group.len();
                let mut name = shortened(root_name, &variant_suffix(index));
                // A component keeps its name in the trash, so the next one that is free counts.
                while source.kind == MockupKind::Component
                    && component_named(workspace_id, project_id, &name).await?.is_some()
                {
                    index += 1;
                    name = shortened(root_name, &variant_suffix(index));
                }

                (name, Some(root_id))
            }
        };
        if source.kind == MockupKind::Component {
            ensure_free_name(workspace_id, project_id, &name, None).await?;
        }
        let mut parts = source.parts.clone();
        let mut carried = Carried::default();
        if project_id != source.project_id
            && let Some(Json(parts)) = &mut parts
        {
            let definitions = definitions_of(workspace_id, source.project_id, &[&*parts]).await?;
            carried = carry(workspace_id, project_id, definitions).await?;
            carried.remap(parts);
        }

        let mut mockup = create!(Mockup {
            workspace_id,
            project_id,
            plan_id,
            kind: source.kind,
            number: next_number(workspace_id, source.kind).await?,
            name,
            device: source.device,
            parts,
            html: source.html.clone(),
            source_path: source.source_path.clone(),
            variant_of_id,
            created_by: user_id,
        })
        .await?;
        save(tx, &mut [&mut mockup], Action::Insert, false, carried.changes).await?;

        view(mockup).await
    })
    .await
}

/// Saves what is there now, then puts other content in its place.
async fn replace(
    mockup: &mut Mockup,
    user_id: Uuid,
    content: ScreenContent,
    device: Option<Device>,
    prompt: String,
) -> laravel::Result<i32> {
    let saved_version = write_version(mockup, user_id, None).await?;
    if let Some(value) = &content.parts {
        // Older parts can close a circle of components that did not exist then.
        ensure_storable(mockup.workspace_id, mockup.project_id, mockup.id, mockup.kind, value).await?;
    }
    let revision = mockup.revision + 1;
    update!(mockup {
        parts: content.parts.map(Json),
        html: content.html,
        device,
        revision,
    })
    .await?;
    write_version(mockup, user_id, Some(prompt)).await?;

    Ok(saved_version)
}

/// Moves every screen of a plan, the trashed ones and variants too, into the project, with the components they use.
/// Call it in the transaction that gives the plan its project, and record the changes it returns.
pub async fn move_plan_mockups(
    _tx: &mut Transaction<'_>,
    plan: &Plan,
    project_id: Uuid,
) -> laravel::Result<Vec<Change>> {
    let mut mockups = Mockup::query()
        .filter(
            Mockup::workspace_id.eq(plan.workspace_id)
                & Mockup::plan_id.eq(plan.id)
                & (Mockup::project_id.is_null() | Mockup::project_id.ne(project_id)),
        )
        .get()
        .await?;
    let sources: HashSet<Option<Uuid>> = mockups.iter().map(|mockup| mockup.project_id).collect();

    let mut changes = Vec::new();
    for source in sources {
        let screens: Vec<&Parts> = mockups
            .iter()
            .filter(|mockup| mockup.project_id == source)
            .filter_map(|mockup| mockup.parts.as_ref().map(|parts| &parts.0))
            .collect();
        let definitions = definitions_of(plan.workspace_id, source, &screens).await?;
        let carried = carry(plan.workspace_id, Some(project_id), definitions).await?;

        for mockup in mockups.iter_mut().filter(|mockup| mockup.project_id == source) {
            let mut parts = mockup.parts.clone();
            if let Some(Json(parts)) = &mut parts {
                carried.remap(parts);
            }
            let revision = mockup.revision + 1;
            update!(mockup {
                project_id: Some(project_id),
                parts,
                revision,
                updated_at: laravel::now(),
            })
            .await?;
            remap_versions(mockup, &carried.ids).await?;
            changes.extend(["mockups", "mockup_versions"].map(|model| Change {
                model,
                id: mockup.id,
                action: Action::Update,
            }));
        }
        changes.extend(carried.changes);
    }

    Ok(changes)
}
