pub mod catalog;
pub mod comments;
pub mod parts;
pub mod versions;

use std::collections::{HashMap, HashSet};

use laravel::db::{self, Json, Transaction};
use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use self::comments::{CommentView, comments_of};
use self::parts::{PartEdit, own_id};
use self::versions::{Pick, version_rows, write_version};
use crate::actions::members::lock_workspace;
use crate::actions::plans::find_plan;
use crate::actions::projects::{ProjectScope, ensure_project, projects_by_id};
use crate::models::{Device, Mockup, MockupHead, MockupKind, Parts, Plan};
use crate::rules::is_hidden;
use crate::sync::{Action, Change, record_change};

const MAX_LISTED_MOCKUPS: u64 = 1000;
const MAX_HTML_BYTES: usize = 512_000;
// The check of the `parts` column.
const MAX_PARTS_BYTES: i32 = 1_048_576;
const MAX_VARIANTS: usize = 25;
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
}

#[derive(Serialize)]
pub struct Edited {
    #[serde(flatten)]
    mockup: MockupView,
    /// The screen that a part came from.
    #[serde(skip_serializing_if = "Option::is_none")]
    from: Option<MockupView>,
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

pub async fn views(workspace_id: Uuid, mockups: Vec<Mockup>) -> laravel::Result<Vec<MockupView>> {
    let mut comments = comments_of(workspace_id, &mockups).await?;
    let summaries = summaries(workspace_id, mockups.iter().map(MockupHead::from).collect()).await?;

    Ok(summaries
        .into_iter()
        .zip(mockups)
        .map(|(summary, mockup)| MockupView {
            comments: comments.remove(&mockup.id).unwrap_or_default(),
            content: ScreenContent {
                parts: mockup.parts.map(|parts| parts.0),
                html: mockup.html,
            },
            summary,
        })
        .collect())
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

/// A mockup the key may not see answers like one that does not exist.
pub async fn find_mockup(
    workspace_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
    is_trashed: bool,
) -> laravel::Result<Mockup> {
    mockup_by_ref(workspace_id, mockup_ref)
        .await?
        .filter(|mockup| mockup.deleted_at.is_some() == is_trashed && scope.allows_home(mockup.project_id))
        .ok_or_else(|| laravel::abort(404))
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

async fn screen_list(
    workspace_id: Uuid,
    scope: &ProjectScope,
    plan_id: Option<Uuid>,
) -> laravel::Result<Vec<MockupSummary>> {
    let heads: Vec<MockupHead> = db::table("mockups")
        .filter(
            Mockup::workspace_id.eq(workspace_id) & Mockup::kind.eq(MockupKind::Screen) & Mockup::deleted_at.is_null(),
        )
        .filter(scope.project_ids().map(|ids| Mockup::project_id.is_in(ids)))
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
        .filter(scope.project_ids().map(|ids| Mockup::project_id.is_in(ids)))
        .order_by(Mockup::created_at.asc())
        .order_by(Mockup::id.asc())
        .limit(MAX_LISTED_MOCKUPS)
        .get()
        .await?;
    mockups.extend(components_of(plan.workspace_id, plan.project_id).await?);

    views(plan.workspace_id, mockups).await
}

pub async fn mockup_page(mockup: Mockup) -> laravel::Result<MockupPage> {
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
    })
}

/// The last step of every write: the plans count as changed and open tabs hear about it. Returns the sync id.
async fn save(
    tx: &mut Transaction<'_>,
    mockups: &mut [&mut Mockup],
    action: Action,
    has_versions: bool,
) -> laravel::Result<i64> {
    let mut changes = Vec::new();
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

/// The components that the parts use, also through other components.
async fn used_component_ids(workspace_id: Uuid, parts: &Parts) -> laravel::Result<Vec<Uuid>> {
    let direct: Vec<String> = parts
        .values()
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
             CROSS JOIN jsonb_each(m.parts) part \
             WHERE part.value->>'type' LIKE 'own:%') \
         SELECT id FROM used"
    )
    .select_as::<(Uuid,)>()
    .await?;

    Ok(rows.into_iter().map(|(id,)| id).collect())
}

/// What `parts` must pass before it becomes the content of this mockup.
async fn ensure_storable(workspace_id: Uuid, mockup_id: Uuid, kind: MockupKind, value: &Parts) -> laravel::Result<()> {
    if let Err(message) = parts::validate(value) {
        invalid!(edits => message);
    }
    if kind == MockupKind::Component && used_component_ids(workspace_id, value).await?.contains(&mockup_id) {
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
        .filter(scope.project_ids().map(|ids| Mockup::project_id.is_in(ids)))
        .count()
        .await?;
    if usize::try_from(found).unwrap_or_default() != wanted.len() {
        invalid!(edits => "A part can open only a screen of this workspace.");
    }

    Ok(())
}

/// A component has a unique name in its project; one in the trash keeps its name.
async fn ensure_free_name(
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> laravel::Result<()> {
    let in_project = match project_id {
        Some(project_id) => Mockup::project_id.eq(project_id),
        None => Mockup::project_id.is_null(),
    };
    let holder = Mockup::first_where(
        Mockup::workspace_id.eq(workspace_id)
            & Mockup::kind.eq(MockupKind::Component)
            & Mockup::name.eq(name)
            & in_project,
    )
    .await?;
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
        if !scope.allows_home(input.project_id) {
            return Err(laravel::abort(404));
        }
        if let Some(project_id) = input.project_id {
            ensure_project(workspace_id, project_id).await?;
        }
        if let Some(plan_id) = plan_id {
            find_plan(workspace_id, plan_id, scope, false).await?;
        }
        match (&input.content.parts, &input.content.html) {
            (Some(value), None) => {
                let opens_ids = value.values().filter_map(|part| part.opens_id);
                ensure_screens(workspace_id, opens_ids, scope).await?;
                ensure_storable(workspace_id, id, input.kind, value).await?;
            }
            (None, Some(html)) if html.len() <= MAX_HTML_BYTES => {}
            (None, Some(_)) => invalid!(content => "The HTML is larger than 500 KB."),
            _ => invalid!(content => "Send either parts or HTML."),
        }
        let is_component = input.kind == MockupKind::Component;
        if is_component {
            ensure_free_name(workspace_id, input.project_id, &input.name, None).await?;
        }

        let mut mockup = create!(Mockup {
            id,
            workspace_id,
            project_id: input.project_id,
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
        save(tx, &mut [&mut mockup], Action::Insert, false).await?;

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
        save(tx, &mut [&mut mockup], Action::Update, false).await?;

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
        save(tx, &mut [&mut mockup], action, false).await?;

        view(mockup).await
    })
    .await
}

async fn apply_edits(mockup: &mut Mockup, edits: &[PartEdit]) -> laravel::Result<()> {
    let Some(Json(mut value)) = mockup.parts.clone() else {
        invalid!(edits => "An HTML screen has no parts.");
    };
    if let Err(message) = parts::apply(&mut value, edits) {
        invalid!(edits => message);
    }

    store_parts(mockup, value).await
}

pub(crate) async fn store_parts(mockup: &mut Mockup, value: Parts) -> laravel::Result<()> {
    ensure_storable(mockup.workspace_id, mockup.id, mockup.kind, &value).await?;
    let revision = mockup.revision + 1;
    update!(mockup {
        parts: Some(Json(value)),
        revision,
    })
    .await?;

    Ok(())
}

/// `from` changes a second screen in the same transaction, for a part that moves between the two.
pub async fn edit_mockup(
    workspace_id: Uuid,
    mockup_ref: &str,
    edits: Vec<PartEdit>,
    from: Option<(Uuid, Vec<PartEdit>)>,
    scope: &ProjectScope,
) -> laravel::Result<Edited> {
    let from_count = from.as_ref().map_or(0, |(_, edits)| edits.len());
    if edits.len() + from_count > parts::MAX_EDITS {
        invalid!(edits => "Send at most 300 changes at once.");
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut mockup = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let from_edits = from.as_ref().map(|(_, edits)| edits.as_slice()).unwrap_or_default();
        let opens_ids = edits.iter().chain(from_edits).filter_map(PartEdit::opens_id);
        ensure_screens(workspace_id, opens_ids, scope).await?;
        apply_edits(&mut mockup, &edits).await?;
        let Some((from_id, from_edits)) = &from else {
            let sync_id = save(tx, &mut [&mut mockup], Action::Update, false).await?;

            return Ok(Edited {
                mockup: view(mockup).await?,
                from: None,
                sync_id,
            });
        };

        let mut source = find_mockup(workspace_id, &from_id.to_string(), scope, false).await?;
        if source.id == mockup.id {
            invalid!(edits => "Send the changes of one screen in one list.");
        }
        apply_edits(&mut source, from_edits).await?;
        let sync_id = save(tx, &mut [&mut mockup, &mut source], Action::Update, false).await?;
        let mut both = views(workspace_id, vec![mockup, source]).await?.into_iter();

        Ok(Edited {
            mockup: both.next().ok_or_else(|| laravel::abort(404))?,
            from: both.next(),
            sync_id,
        })
    })
    .await
}

fn shortened(name: &str, suffix: &str) -> String {
    let kept: String = name.chars().take(MAX_NAME_CHARS - suffix.chars().count()).collect();

    kept + suffix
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
                    (plan_id, project_id) = (Some(plan.id), plan.project_id.or(project_id));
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
                // The first screen counts as A, so the first variant is B.
                let letter = (b'A' + u8::try_from(group.len()).unwrap_or_default()) as char;

                (shortened(root_name, &format!(" {letter}")), Some(root_id))
            }
        };
        if source.kind == MockupKind::Component {
            ensure_free_name(workspace_id, project_id, &name, None).await?;
        }

        let mut mockup = create!(Mockup {
            workspace_id,
            project_id,
            plan_id,
            kind: source.kind,
            number: next_number(workspace_id, source.kind).await?,
            name,
            device: source.device,
            parts: source.parts.clone(),
            html: source.html.clone(),
            source_path: source.source_path.clone(),
            variant_of_id,
            created_by: user_id,
        })
        .await?;
        save(tx, &mut [&mut mockup], Action::Insert, false).await?;

        view(mockup).await
    })
    .await
}

/// Saves what is there now, then puts other content in its place.
async fn replace(mockup: &mut Mockup, user_id: Uuid, content: ScreenContent, prompt: String) -> laravel::Result<i32> {
    let saved_version = write_version(mockup, user_id, None).await?;
    if let Some(value) = &content.parts {
        // Older parts can close a circle of components that did not exist then.
        ensure_storable(mockup.workspace_id, mockup.id, mockup.kind, value).await?;
    }
    let revision = mockup.revision + 1;
    update!(mockup {
        parts: content.parts.map(Json),
        html: content.html,
        revision,
    })
    .await?;
    write_version(mockup, user_id, Some(prompt)).await?;

    Ok(saved_version)
}

/// The first screen takes over the design of the variant and keeps its key.
pub async fn use_variant(
    workspace_id: Uuid,
    user_id: Uuid,
    mockup_ref: &str,
    scope: &ProjectScope,
) -> laravel::Result<Replaced> {
    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut variant = find_mockup(workspace_id, mockup_ref, scope, false).await?;
        let root_id = variant.variant_of_id.ok_or_else(|| laravel::abort(404))?;
        let mut root = find_mockup(workspace_id, &root_id.to_string(), scope, false).await?;
        let deleted_at: Option<Timestamp> = Some(laravel::now().into());
        update!(variant { deleted_at }).await?;
        let content = ScreenContent {
            parts: variant.parts.clone().map(|parts| parts.0),
            html: variant.html.clone(),
        };
        let prompt = format!("Use {}", variant.name);
        let saved_version = replace(&mut root, user_id, content, prompt).await?;
        save(tx, &mut [&mut root, &mut variant], Action::Update, true).await?;

        Ok(Replaced {
            mockup: view(root).await?,
            saved_version,
        })
    })
    .await
}
