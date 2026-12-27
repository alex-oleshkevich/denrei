use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::model::{Columns, row};
use laravel::prelude::Enum;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use laravel::validation::{Validate, invalid};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::plans::{find_plan, linked_issues, save_content};
use crate::actions::projects::{ProjectScope, projects_by_id};
use crate::models::{
    BoardBody, CardKind, CardRef, Epic, File, Mockup, MockupKind, Plan, PlanItem, PlanItemBody, PlanItemKind, Release,
};
use crate::sync::{Action, Change, record_change};

const MAX_BOARD_ITEMS: usize = 2000;
const MAX_TEXT_CHARS: usize = 10_000;
// With the longest text the body stays under the column's 256 KB.
const MAX_POINTS: usize = 3000;
const MAX_COORDINATE: f64 = 10_000_000.0;
const MAX_PEN_WIDTH: f64 = 100.0;
pub(super) const ISSUE_CARD_WIDTH: f64 = 240.0;
pub(super) const ISSUE_CARD_HEIGHT: f64 = 96.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "lowercase")]
pub enum BoardItemKind {
    Sticky,
    Shape,
    Text,
    Arrow,
    Ink,
    Image,
    Frame,
    Card,
    /// The place of a draft issue; the plan has the issue itself.
    Issue,
    Screen,
    Page,
}

impl BoardItemKind {
    pub(super) fn stored(self) -> PlanItemKind {
        match self {
            Self::Sticky => PlanItemKind::Sticky,
            Self::Shape => PlanItemKind::Shape,
            Self::Text => PlanItemKind::Text,
            Self::Arrow => PlanItemKind::Arrow,
            Self::Ink => PlanItemKind::Ink,
            Self::Image => PlanItemKind::Image,
            Self::Frame => PlanItemKind::Frame,
            Self::Card => PlanItemKind::Card,
            Self::Issue => PlanItemKind::Draft,
            Self::Screen => PlanItemKind::Screen,
            Self::Page => PlanItemKind::Page,
        }
    }

    pub(super) fn of(kind: PlanItemKind) -> Option<Self> {
        Some(match kind {
            PlanItemKind::Sticky => Self::Sticky,
            PlanItemKind::Shape => Self::Shape,
            PlanItemKind::Text => Self::Text,
            PlanItemKind::Arrow => Self::Arrow,
            PlanItemKind::Ink => Self::Ink,
            PlanItemKind::Image => Self::Image,
            PlanItemKind::Frame => Self::Frame,
            PlanItemKind::Card => Self::Card,
            PlanItemKind::Draft => Self::Issue,
            PlanItemKind::Screen => Self::Screen,
            PlanItemKind::Page => Self::Page,
            PlanItemKind::Epic | PlanItemKind::Fact => return None,
        })
    }
}

#[derive(Deserialize, Validate)]
pub struct BoardItemInput {
    pub(super) plan_item_id: Uuid,
    pub(super) kind: BoardItemKind,
    #[serde(default)]
    pub(super) body: BoardBody,
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) w: f64,
    pub(super) h: f64,
    pub(super) z: f64,
    pub(super) frame_id: Option<Uuid>,
    pub(super) from_id: Option<Uuid>,
    pub(super) to_id: Option<Uuid>,
    pub(super) file_id: Option<Uuid>,
    pub(super) mockup_id: Option<Uuid>,
    pub(super) page_id: Option<Uuid>,
    pub(super) sort_order: Option<f64>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct BoardChange {
    pub upsert: Vec<BoardItemInput>,
    pub remove: Vec<Uuid>,
}

#[derive(Serialize)]
pub struct BoardItemView {
    plan_item_id: Uuid,
    kind: BoardItemKind,
    body: Value,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    z: f64,
    frame_id: Option<Uuid>,
    from_id: Option<Uuid>,
    to_id: Option<Uuid>,
    file_id: Option<Uuid>,
    mockup_id: Option<Uuid>,
    page_id: Option<Uuid>,
    sort_order: Option<f64>,
}

impl BoardItemView {
    /// What an item says and what it connects, without where it is.
    pub fn outline(self) -> Value {
        let mut outline = json!({
            "id": self.plan_item_id,
            "kind": self.kind,
            "text": self.body.get("text"),
            "shape": self.body.get("shape"),
            "hue": self.body.get("hue"),
            "target": self.body.get("target"),
            "frame": self.frame_id,
            "from": self.from_id,
            "to": self.to_id,
            "page": self.page_id,
            "mockup_id": self.mockup_id,
        });
        if let Some(fields) = outline.as_object_mut() {
            fields.retain(|_, value| !value.is_null());
        }

        outline
    }
}

/// Everything of a plan the board can touch, drafts and blocker arrows included.
pub(super) async fn board_rows(plan: &Plan) -> laravel::Result<Vec<PlanItem>> {
    PlanItem::query()
        .filter(
            PlanItem::workspace_id.eq(plan.workspace_id)
                & PlanItem::plan_id.eq(plan.id)
                & PlanItem::kind.is_not_in([PlanItemKind::Epic, PlanItemKind::Fact]),
        )
        .order_by(PlanItem::created_at.asc())
        .order_by(PlanItem::id.asc())
        .get()
        .await
}

async fn live_screen_ids(plan: &Plan) -> laravel::Result<HashSet<Uuid>> {
    Ok(Mockup::query()
        .filter(
            Mockup::workspace_id.eq(plan.workspace_id)
                & Mockup::plan_id.eq(plan.id)
                & Mockup::kind.eq(MockupKind::Screen)
                & Mockup::deleted_at.is_null(),
        )
        .pluck(Mockup::id)
        .await?
        .into_iter()
        .collect())
}

fn draft_ids(rows: &[PlanItem]) -> HashSet<Uuid> {
    rows.iter()
        .filter(|row| row.kind == PlanItemKind::Draft)
        .map(|row| row.id)
        .collect()
}

/// An arrow between two drafts is a blocker, which belongs to the plan and not to the board.
fn is_blocker(drafts: &HashSet<Uuid>, from_id: Option<Uuid>, to_id: Option<Uuid>) -> bool {
    [from_id, to_id]
        .iter()
        .all(|end| end.is_some_and(|id| drafts.contains(&id)))
}

/// How the real items of cards are called today; one that is gone or out of scope is left out.
async fn card_targets(
    workspace_id: Uuid,
    cards: &[CardRef],
    scope: &ProjectScope,
) -> laravel::Result<HashMap<Uuid, (CardKind, Value)>> {
    let ids_of = |kind: CardKind| -> Vec<Uuid> {
        cards
            .iter()
            .filter(|card| card.kind == kind)
            .map(|card| card.target_id)
            .collect()
    };
    let issues = linked_issues(workspace_id, ids_of(CardKind::Issue)).await?;
    let epics = Epic::query()
        .filter(
            Epic::workspace_id.eq(workspace_id) & Epic::id.is_in(ids_of(CardKind::Epic)) & Epic::deleted_at.is_null(),
        )
        .get()
        .await?;
    let releases = Release::query()
        .filter(
            Release::workspace_id.eq(workspace_id)
                & Release::id.is_in(ids_of(CardKind::Release))
                & Release::deleted_at.is_null(),
        )
        .get()
        .await?;
    let project_ids = epics
        .iter()
        .map(|epic| epic.project_id)
        .chain(releases.iter().map(|release| release.project_id))
        .collect();
    let projects = projects_by_id(workspace_id, project_ids).await?;

    let mut targets: HashMap<Uuid, (CardKind, Value)> = HashMap::new();
    for (id, issue) in issues {
        if !issue.is_trashed && scope.allows(issue.project_id) {
            let view = json!({ "title": issue.title, "key": issue.key, "status": issue.status });
            targets.insert(id, (CardKind::Issue, view));
        }
    }
    let epics = epics
        .into_iter()
        .map(|epic| (CardKind::Epic, epic.id, epic.project_id, epic.title));
    let releases = releases.into_iter().map(|release| {
        let title = match release.name.as_deref().map(str::trim) {
            Some(name) if !name.is_empty() => format!("{} · {name}", release.version),
            _ => release.version,
        };

        (CardKind::Release, release.id, release.project_id, title)
    });
    for (kind, id, project_id, title) in epics.chain(releases) {
        if let Some(project) = projects.get(&project_id).filter(|_| scope.allows(project_id)) {
            targets.insert(id, (kind, json!({ "title": title, "key": project.key })));
        }
    }

    Ok(targets)
}

fn item_body(row: &PlanItem, targets: &HashMap<Uuid, (CardKind, Value)>) -> laravel::Result<Value> {
    // A draft's text belongs to the plan, so its place has no body.
    let body = match (row.kind, &row.body.board) {
        (PlanItemKind::Draft, _) | (_, None) => return Ok(json!({})),
        (_, Some(body)) => body,
    };
    let mut value = serde_json::to_value(body)?;
    if let Some(card) = body.target {
        match targets.get(&card.target_id).filter(|(kind, _)| *kind == card.kind) {
            Some((_, found)) => {
                let mut target = serde_json::to_value(card)?;
                if let (Some(target), Some(found)) = (target.as_object_mut(), found.as_object()) {
                    target.extend(found.clone());
                }
                value["target"] = target;
            }
            None => {
                if let Some(fields) = value.as_object_mut() {
                    fields.remove("target");
                }
            }
        }
    }

    Ok(value)
}

pub async fn board_view(plan: &Plan, scope: &ProjectScope) -> laravel::Result<Vec<BoardItemView>> {
    let rows = board_rows(plan).await?;
    let screens = live_screen_ids(plan).await?;
    let drafts = draft_ids(&rows);
    let shown: Vec<&PlanItem> = rows
        .iter()
        .filter(|row| match row.kind {
            PlanItemKind::Draft => row.deleted_at.is_none() && row.x.is_some(),
            PlanItemKind::Screen => row.mockup_id.is_some_and(|id| screens.contains(&id)),
            PlanItemKind::Arrow => row.deleted_at.is_none() && !is_blocker(&drafts, row.from_id, row.to_id),
            _ => row.deleted_at.is_none(),
        })
        .collect();
    // A draft without a place still stands in its column, so an arrow can lead to it.
    let ends: HashSet<Uuid> = shown
        .iter()
        .map(|row| row.id)
        .chain(
            rows.iter()
                .filter(|row| row.kind == PlanItemKind::Draft && row.deleted_at.is_none())
                .map(|row| row.id),
        )
        .collect();
    let cards: Vec<CardRef> = shown
        .iter()
        .filter_map(|row| row.body.board.as_ref().and_then(|body| body.target))
        .collect();
    let targets = card_targets(plan.workspace_id, &cards, scope).await?;

    shown
        .into_iter()
        .filter(|row| [row.from_id, row.to_id].iter().flatten().all(|id| ends.contains(id)))
        .filter_map(|row| Some((BoardItemKind::of(row.kind)?, row)))
        .map(|(kind, row)| {
            let is_issue = kind == BoardItemKind::Issue;

            Ok(BoardItemView {
                plan_item_id: row.id,
                kind,
                body: item_body(row, &targets)?,
                x: row.x.unwrap_or_default(),
                y: row.y.unwrap_or_default(),
                w: row.w.unwrap_or(if is_issue { ISSUE_CARD_WIDTH } else { 0.0 }),
                h: row.h.unwrap_or(if is_issue { ISSUE_CARD_HEIGHT } else { 0.0 }),
                z: row.z.unwrap_or_default(),
                frame_id: row.frame_id,
                from_id: row.from_id,
                to_id: row.to_id,
                file_id: row.file_id,
                mockup_id: row.mockup_id,
                page_id: row.page_id,
                sort_order: (kind == BoardItemKind::Page).then_some(row.sort_order).flatten(),
            })
        })
        .collect()
}

fn ensure_sane(item: &BoardItemInput) -> laravel::Result<()> {
    let body = &item.body;
    let points = body.points.as_deref().unwrap_or_default();
    if body
        .text
        .as_ref()
        .is_some_and(|text| text.chars().count() > MAX_TEXT_CHARS)
    {
        invalid!(upsert => "A text on the board has at most 10,000 characters.");
    }
    if points.len() > MAX_POINTS {
        invalid!(upsert => "A drawing has at most 3,000 points.");
    }
    let is_near = |number: f64| number.is_finite() && number.abs() <= MAX_COORDINATE;
    let numbers = [item.x, item.y, item.w, item.h, item.z]
        .into_iter()
        .chain(item.sort_order)
        .chain(points.iter().flat_map(|point| [point.x, point.y]))
        .chain(body.drawn.iter().flat_map(|drawn| [drawn.w, drawn.h]));
    if !numbers.into_iter().all(is_near)
        || body
            .pen_width
            .is_some_and(|width| !(0.0..=MAX_PEN_WIDTH).contains(&width))
    {
        invalid!(upsert => "A number of an item is out of range.");
    }

    Ok(())
}

/// What the plan's board is after the change, to check every link between items against.
fn ensure_links(rows: &[PlanItem], change: &BoardChange, gone: &HashSet<Uuid>) -> laravel::Result<()> {
    let drafts = draft_ids(rows);
    let mut after: HashMap<Uuid, PlanItemKind> = rows
        .iter()
        .filter(|row| !gone.contains(&row.id) || row.kind == PlanItemKind::Draft)
        .filter(|row| row.kind != PlanItemKind::Draft || row.deleted_at.is_none())
        .map(|row| (row.id, row.kind))
        .collect();
    after.extend(change.upsert.iter().map(|item| (item.plan_item_id, item.kind.stored())));
    if after.values().filter(|kind| **kind != PlanItemKind::Draft).count() > MAX_BOARD_ITEMS {
        invalid!(upsert => "A board holds at most 2,000 items.");
    }

    for item in &change.upsert {
        let is_a = |id: Option<Uuid>, kind: PlanItemKind| id.is_none_or(|id| after.get(&id) == Some(&kind));
        if !is_a(item.frame_id, PlanItemKind::Frame) || !is_a(item.page_id, PlanItemKind::Page) {
            invalid!(upsert => "An item names a frame or a page that is not on this board.");
        }
        let ends = [item.from_id, item.to_id];
        if item.kind != BoardItemKind::Arrow && ends.iter().any(Option::is_some) {
            invalid!(upsert => "Only an arrow has ends.");
        }
        let is_end = |id: &Uuid| {
            after
                .get(id)
                .is_some_and(|kind| !matches!(kind, PlanItemKind::Arrow | PlanItemKind::Page))
        };
        if !ends.iter().flatten().all(is_end) {
            invalid!(upsert => "An arrow leads to an item that is not on this board.");
        }
        if is_blocker(&drafts, item.from_id, item.to_id) {
            invalid!(upsert => "A link between two draft issues is a blocker. Set it on the issue.");
        }
    }

    Ok(())
}

async fn ensure_screens(plan: &Plan, rows: &[PlanItem], items: &[BoardItemInput]) -> laravel::Result<()> {
    if items
        .iter()
        .all(|item| item.kind != BoardItemKind::Screen && item.mockup_id.is_none())
    {
        return Ok(());
    }

    let screens = live_screen_ids(plan).await?;
    let mut taken: HashMap<Uuid, Uuid> = rows.iter().filter_map(|row| Some((row.mockup_id?, row.id))).collect();
    for item in items {
        let is_screen = item.kind == BoardItemKind::Screen;
        match item.mockup_id {
            Some(mockup_id) if is_screen && screens.contains(&mockup_id) => {
                if *taken.entry(mockup_id).or_insert(item.plan_item_id) != item.plan_item_id {
                    invalid!(upsert => "This screen is already on the board.");
                }
            }
            None if !is_screen => {}
            _ => invalid!(upsert => "Choose a screen of this plan."),
        }
    }

    Ok(())
}

/// An image that the sweep marked while Undo held it comes back.
async fn claim_images(
    workspace_id: Uuid,
    rows: &HashMap<Uuid, &PlanItem>,
    items: &[BoardItemInput],
) -> laravel::Result<()> {
    if items
        .iter()
        .any(|item| (item.kind == BoardItemKind::Image) != item.file_id.is_some())
    {
        invalid!(upsert => "An image needs a file, and only an image has one.");
    }
    let added: HashSet<Uuid> = items
        .iter()
        .filter(|item| {
            rows.get(&item.plan_item_id)
                .is_none_or(|row| row.file_id != item.file_id)
        })
        .filter_map(|item| item.file_id)
        .collect();
    if added.is_empty() {
        return Ok(());
    }

    let images = File::workspace_id.eq(workspace_id)
        & File::id.is_in(added.iter().copied().collect::<Vec<_>>())
        & File::mime.like("image/%");
    if File::query().filter(images.clone()).count().await? != added.len() as u64 {
        invalid!(upsert => "Choose an image you uploaded.");
    }
    File::query()
        .filter(images)
        .update()
        .deleted_at(None::<Timestamp>)
        .await?;

    Ok(())
}

/// A card keeps what it shows when the browser was never told, and a new target must be visible.
async fn card_of(
    workspace_id: Uuid,
    rows: &HashMap<Uuid, &PlanItem>,
    items: &mut [BoardItemInput],
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let mut picked = Vec::new();
    for item in items {
        let stored = rows
            .get(&item.plan_item_id)
            .and_then(|row| row.body.board.as_ref())
            .and_then(|body| body.target);
        match item.body.target {
            Some(_) if item.kind != BoardItemKind::Card => invalid!(upsert => "Only a card shows a target."),
            Some(card) if Some(card) != stored => picked.push(card),
            Some(_) => {}
            None => item.body.target = stored,
        }
    }
    if picked.is_empty() {
        return Ok(());
    }

    let targets = card_targets(workspace_id, &picked, scope).await?;
    if !picked
        .iter()
        .all(|card| targets.get(&card.target_id).is_some_and(|(kind, _)| *kind == card.kind))
    {
        invalid!(upsert => "Choose an issue, epic or release that you can open.");
    }

    Ok(())
}

/// What a board change writes to an item. The framework takes a tuple of six columns at most.
struct ItemColumns;

impl Columns<PlanItem> for ItemColumns {
    fn names(self) -> Vec<&'static str> {
        vec![
            PlanItem::body.name(),
            PlanItem::sort_order.name(),
            PlanItem::x.name(),
            PlanItem::y.name(),
            PlanItem::w.name(),
            PlanItem::h.name(),
            PlanItem::z.name(),
            PlanItem::page_id.name(),
            PlanItem::frame_id.name(),
            PlanItem::from_id.name(),
            PlanItem::to_id.name(),
            PlanItem::file_id.name(),
            PlanItem::mockup_id.name(),
        ]
    }
}

/// Three statements at most. The database checks links at the end of each, so new items go before what may link to them.
async fn save_items(plan: &Plan, rows: &HashMap<Uuid, &PlanItem>, items: Vec<BoardItemInput>) -> laravel::Result<()> {
    let (places, items): (Vec<_>, Vec<_>) = items.into_iter().partition(|item| item.kind == BoardItemKind::Issue);
    let (changed, added): (Vec<_>, Vec<_>) = items
        .into_iter()
        .partition(|item| rows.contains_key(&item.plan_item_id));
    let to_row = |item: BoardItemInput| {
        let is_page = item.kind == BoardItemKind::Page;
        let is_frame = item.kind == BoardItemKind::Frame;

        row!(PlanItem {
            id: item.plan_item_id,
            workspace_id: plan.workspace_id,
            plan_id: plan.id,
            kind: item.kind.stored(),
            body: db::Json(PlanItemBody {
                board: Some(item.body),
                ..PlanItemBody::default()
            }),
            sort_order: item.sort_order.filter(|_| is_page),
            x: Some(item.x),
            y: Some(item.y),
            w: Some(item.w),
            h: Some(item.h),
            z: Some(item.z),
            // Pages and frames do not nest.
            page_id: item.page_id.filter(|_| !is_page),
            frame_id: item.frame_id.filter(|_| !is_frame && !is_page),
            from_id: item.from_id,
            to_id: item.to_id,
            file_id: item.file_id,
            mockup_id: item.mockup_id,
        })
    };
    // Not an upsert: an id that another workspace took since the check must fail, never change its row.
    if !added.is_empty() {
        PlanItem::insert(added.into_iter().map(to_row)).await?;
    }
    if !changed.is_empty() {
        PlanItem::upsert(changed.into_iter().map(to_row), [PlanItem::id], ItemColumns).await?;
    }

    let places: Vec<_> = places
        .into_iter()
        .filter_map(|item| Some((rows.get(&item.plan_item_id)?, item)))
        .map(|(draft, item)| {
            row!(PlanItem {
                id: draft.id,
                workspace_id: draft.workspace_id,
                plan_id: draft.plan_id,
                kind: draft.kind,
                body: draft.body.clone(),
                epic_item_id: draft.epic_item_id,
                x: Some(item.x),
                y: Some(item.y),
                z: Some(item.z),
                page_id: item.page_id,
                frame_id: item.frame_id,
            })
        })
        .collect();
    if !places.is_empty() {
        PlanItem::upsert(
            places,
            [PlanItem::id],
            (
                PlanItem::x,
                PlanItem::y,
                PlanItem::z,
                PlanItem::page_id,
                PlanItem::frame_id,
            ),
        )
        .await?;
    }

    Ok(())
}

async fn trash_mockups(tx: &mut db::Transaction<'_>, workspace_id: Uuid, mockup_ids: Vec<Uuid>) -> laravel::Result<()> {
    if mockup_ids.is_empty() {
        return Ok(());
    }

    let now: Timestamp = laravel::now().into();
    Mockup::query()
        .filter(
            Mockup::workspace_id.eq(workspace_id) & Mockup::id.is_in(mockup_ids.clone()) & Mockup::deleted_at.is_null(),
        )
        .update()
        .deleted_at(Some(now))
        .updated_at(now)
        .await?;
    let changes: Vec<Change> = mockup_ids
        .into_iter()
        .map(|id| Change {
            model: "mockups",
            id,
            action: Action::Delete,
        })
        .collect();
    record_change(tx, workspace_id, &changes).await?;

    Ok(())
}

/// Applies the whole change or nothing of it, and returns its sync id.
pub async fn change_board(
    workspace_id: Uuid,
    plan_id: Uuid,
    mut change: BoardChange,
    scope: &ProjectScope,
) -> laravel::Result<i64> {
    if change.upsert.len() + change.remove.len() > MAX_BOARD_ITEMS {
        invalid!(upsert => "Change at most 2,000 items at once.");
    }
    change.upsert.iter().try_for_each(ensure_sane)?;
    let upserted: HashSet<Uuid> = change.upsert.iter().map(|item| item.plan_item_id).collect();
    if upserted.len() != change.upsert.len() || change.remove.iter().any(|id| upserted.contains(id)) {
        invalid!(upsert => "Name each item once.");
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let rows = board_rows(&plan).await?;
        let by_id: HashMap<Uuid, &PlanItem> = rows.iter().map(|row| (row.id, row)).collect();
        let drafts = draft_ids(&rows);
        let unknown: Vec<Uuid> = upserted
            .iter()
            .chain(&change.remove)
            .copied()
            .filter(|id| !by_id.contains_key(id))
            .collect();
        // What another plan or the outline has answers like it is missing.
        if !unknown.is_empty() && PlanItem::query().filter(PlanItem::id.is_in(unknown)).exists().await? {
            return Err(laravel::abort(404));
        }
        let is_blocker_row = |id: &Uuid| {
            by_id
                .get(id)
                .is_some_and(|row| is_blocker(&drafts, row.from_id, row.to_id))
        };
        if upserted.iter().chain(&change.remove).any(is_blocker_row) {
            return Err(laravel::abort(404));
        }
        for item in &change.upsert {
            let row = by_id.get(&item.plan_item_id);
            let is_same_kind = row.is_none_or(|row| row.kind == item.kind.stored() && row.deleted_at.is_none());
            if !is_same_kind || (item.kind == BoardItemKind::Issue && row.is_none()) {
                return Err(laravel::abort(404));
            }
        }

        let removed_pages: HashSet<Uuid> = change
            .remove
            .iter()
            .copied()
            .filter(|id| by_id.get(id).is_some_and(|row| row.kind == PlanItemKind::Page))
            .collect();
        let mut gone: HashSet<Uuid> = change.remove.iter().copied().collect();
        gone.extend(
            rows.iter()
                .filter(|row| row.kind != PlanItemKind::Draft && !upserted.contains(&row.id))
                .filter(|row| row.page_id.is_some_and(|page_id| removed_pages.contains(&page_id)))
                .map(|row| row.id),
        );
        ensure_links(&rows, &change, &gone)?;
        ensure_screens(&plan, &rows, &change.upsert).await?;
        claim_images(workspace_id, &by_id, &change.upsert).await?;
        card_of(workspace_id, &by_id, &mut change.upsert, scope).await?;

        save_items(&plan, &by_id, std::mem::take(&mut change.upsert)).await?;
        let unplaced: Vec<Uuid> = gone.iter().copied().filter(|id| drafts.contains(id)).collect();
        PlanItem::query()
            .filter(PlanItem::plan_id.eq(plan.id) & PlanItem::id.is_in(unplaced))
            .update()
            .x(None::<f64>)
            .y(None::<f64>)
            .z(None::<f64>)
            .page_id(None::<Uuid>)
            .frame_id(None::<Uuid>)
            .await?;
        // The screens that leave with their page take their mockups to the trash.
        let trashed: Vec<Uuid> = rows
            .iter()
            .filter(|row| !removed_pages.is_empty() && gone.contains(&row.id))
            .filter_map(|row| row.mockup_id)
            .collect();
        let deleted: Vec<Uuid> = gone.iter().copied().filter(|id| !drafts.contains(id)).collect();
        PlanItem::query()
            .filter(PlanItem::plan_id.eq(plan.id) & PlanItem::id.is_in(deleted))
            .delete()
            .await?;
        trash_mockups(tx, workspace_id, trashed).await?;

        save_content(tx, &mut plan, "plan_items").await
    })
    .await
}
