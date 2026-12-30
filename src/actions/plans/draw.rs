use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, invalid};
use rmcp::schemars;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::actions::members::lock_workspace;
use crate::actions::plans::board::{
    BoardChange, BoardItemInput, BoardItemKind, ISSUE_CARD_HEIGHT, ISSUE_CARD_WIDTH, board_rows, change_board,
};
use crate::actions::plans::items::{PlanItemChange, update_item};
use crate::actions::plans::placement::{Node, Rect, place};
use crate::actions::plans::write::{MAX_ENTRIES, Names, word};
use crate::actions::plans::{find_plan, save};
use crate::actions::projects::ProjectScope;
use crate::models::{ArrowHeads, BoardBody, BoardShape, Device, Hue, LineStyle, Plan, PlanItem, PlanItemKind};
use crate::sync::Action;

// The sizes of the board in `ui/src/features/plans/board/geometry.ts` and `design/design-types.ts`.
const STICKY_SIZE: (f64, f64) = (160.0, 160.0);
const SHAPE_SIZE: (f64, f64) = (176.0, 80.0);
const TEXT_SIZE: (f64, f64) = (192.0, 32.0);
const FRAME_SIZE: (f64, f64) = (480.0, 320.0);
const PHONE_SIZE: (f64, f64) = (375.0, 812.0);
const TABLET_SIZE: (f64, f64) = (834.0, 1112.0);
const DESKTOP_SIZE: (f64, f64) = (1280.0, 800.0);
/// The name of a screen stands above it.
const SCREEN_HEAD: f64 = 48.0;
// A guess at how text wraps, on the large side.
const CHAR_WIDTH: f64 = 10.0;
const LINE_HEIGHT: f64 = 24.0;
const TEXT_PADDING: f64 = 32.0;

const KINDS: &str = "kind must be sticky, shape, text, frame or arrow.";
const SHAPES: &str = "shape must be box, step, ellipse, decision, actor, triangle, io or data.";
const HUES: &str = "hue must be red, orange, amber, green, teal, blue, indigo, purple or pink.";

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct DrawItem {
    /// The id of an item to change, or a new name of your choice to add one.
    pub id: String,
    /// sticky, shape, text, frame or arrow; needed to add one.
    pub kind: Option<String>,
    /// The words on it; for a frame its title, for an arrow its label.
    pub text: Option<String>,
    /// For a shape: box, step, ellipse, decision, actor, triangle, io or data.
    pub shape: Option<String>,
    /// red, orange, amber, green, teal, blue, indigo, purple or pink.
    pub hue: Option<String>,
    /// For an arrow: the item or draft issue it starts at, by id or new name.
    pub from: Option<String>,
    /// For an arrow: the item or draft issue it leads to.
    pub to: Option<String>,
    /// For a new item: the frame it goes in, by id or new name.
    pub frame: Option<String>,
}

fn is_drawable(kind: PlanItemKind) -> bool {
    matches!(
        kind,
        PlanItemKind::Sticky | PlanItemKind::Shape | PlanItemKind::Text | PlanItemKind::Frame | PlanItemKind::Arrow
    )
}

fn drawable(rows: &HashMap<Uuid, &PlanItem>, item_id: Uuid) -> laravel::Result<PlanItem> {
    rows.get(&item_id)
        .filter(|row| is_drawable(row.kind))
        .map(|row| (*row).clone())
        .ok_or_else(|| laravel::abort(404))
}

fn size_of(kind: BoardItemKind, text: &str) -> (f64, f64) {
    let (width, height) = match kind {
        BoardItemKind::Sticky => STICKY_SIZE,
        BoardItemKind::Shape => SHAPE_SIZE,
        BoardItemKind::Frame => return FRAME_SIZE,
        _ => TEXT_SIZE,
    };
    let per_line = ((width - TEXT_PADDING) / CHAR_WIDTH).floor();
    let lines: f64 = text
        .lines()
        .map(|line| (line.chars().count() as f64 / per_line).ceil().max(1.0))
        .sum();

    (width, height.max(lines * LINE_HEIGHT + TEXT_PADDING))
}

fn set_body(body: &mut BoardBody, entry: &DrawItem) -> laravel::Result<()> {
    if let Some(text) = &entry.text {
        body.text = Some(text.clone());
    }
    if let Some(shape) = &entry.shape {
        body.shape = Some(word::<BoardShape>(shape, SHAPES)?);
    }
    if let Some(hue) = &entry.hue {
        body.hue = Some(word::<Hue>(hue, HUES)?);
    }

    Ok(())
}

/// Where a page's things are now; an arrow takes no room.
fn placed_on<'a>(rows: impl Iterator<Item = &'a PlanItem>) -> HashMap<Uuid, Rect> {
    rows.filter(|row| !matches!(row.kind, PlanItemKind::Arrow | PlanItemKind::Page))
        .filter_map(|row| {
            let is_draft = row.kind == PlanItemKind::Draft;
            let head = if row.kind == PlanItemKind::Screen {
                SCREEN_HEAD
            } else {
                0.0
            };
            let rect = Rect {
                x: row.x?,
                y: row.y? - head,
                w: row.w.unwrap_or(if is_draft { ISSUE_CARD_WIDTH } else { 0.0 }),
                h: row.h.unwrap_or(if is_draft { ISSUE_CARD_HEIGHT } else { 0.0 }) + head,
            };

            Some((row.id, rect))
        })
        .collect()
}

fn new_input(plan_item_id: Uuid, kind: BoardItemKind, body: BoardBody, rect: Rect, z: f64) -> BoardItemInput {
    BoardItemInput {
        plan_item_id,
        kind,
        body,
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        z,
        frame_id: None,
        from_id: None,
        to_id: None,
        file_id: None,
        mockup_id: None,
        page_id: None,
        sort_order: None,
    }
}

/// The pages of a board, first one first. A board without any has one page all the same.
pub(super) fn page_ids(rows: &[PlanItem]) -> Vec<Uuid> {
    let mut pages: Vec<&PlanItem> = rows
        .iter()
        .filter(|row| row.kind == PlanItemKind::Page && row.deleted_at.is_none())
        .collect();
    pages.sort_by(|a, b| {
        let order = a
            .sort_order
            .unwrap_or_default()
            .total_cmp(&b.sort_order.unwrap_or_default());

        order.then_with(|| a.id.cmp(&b.id))
    });

    pages.iter().map(|page| page.id).collect()
}

/// A new item that still needs a place.
struct Added {
    item_id: Uuid,
    kind: BoardItemKind,
    body: BoardBody,
    frame_id: Option<Uuid>,
}

/// The board as it is, and what one call makes of it.
struct Drawing<'a> {
    live: HashMap<Uuid, &'a PlanItem>,
    drafts: HashSet<Uuid>,
    pages: Vec<Uuid>,
    /// The page that new items go on.
    page: Option<Uuid>,
    names: Names,
    z: f64,
    upsert: Vec<BoardItemInput>,
    added: Vec<Added>,
    links: Vec<(Uuid, Uuid)>,
    blockers: Vec<(Uuid, Uuid)>,
    /// The names of arrows that became blockers: they are no item of the board, so they have no id.
    without_item: HashSet<String>,
}

impl<'a> Drawing<'a> {
    fn new(rows: &'a [PlanItem], page_id: Option<Uuid>, names: Names) -> laravel::Result<Self> {
        let live: HashMap<Uuid, &PlanItem> = rows
            .iter()
            .filter(|row| row.deleted_at.is_none())
            .map(|row| (row.id, row))
            .collect();
        let pages = page_ids(rows);
        if page_id.is_some_and(|page_id| !pages.contains(&page_id)) {
            return Err(laravel::abort(404));
        }

        Ok(Self {
            drafts: live
                .values()
                .filter(|row| row.kind == PlanItemKind::Draft)
                .map(|row| row.id)
                .collect(),
            page: page_id.or_else(|| pages.first().copied()),
            z: live.values().filter_map(|row| row.z).fold(0.0, f64::max),
            live,
            pages,
            names,
            upsert: Vec::new(),
            added: Vec::new(),
            links: Vec::new(),
            blockers: Vec::new(),
            without_item: HashSet::new(),
        })
    }

    fn end(&self, end: Option<&String>) -> laravel::Result<Option<Uuid>> {
        end.map(|id| self.names.id(id)).transpose()
    }

    /// Changes what an item says or joins; its place stays.
    fn change(&mut self, entry: &DrawItem, kind: Option<BoardItemKind>) -> laravel::Result<()> {
        let row = drawable(&self.live, self.names.id(&entry.id)?)?;
        let found = BoardItemKind::of(row.kind).ok_or_else(|| laravel::abort(404))?;
        if kind.is_some_and(|kind| kind != found) {
            invalid!(kind => "An item keeps its kind.");
        }
        if entry.frame.is_some() {
            invalid!(frame => "Only a new item can be put in a frame.");
        }
        let mut body = row.body.board.clone().unwrap_or_default();
        set_body(&mut body, entry)?;
        let rect = Rect {
            x: row.x.unwrap_or_default(),
            y: row.y.unwrap_or_default(),
            w: row.w.unwrap_or_default(),
            h: row.h.unwrap_or_default(),
        };
        self.upsert.push(BoardItemInput {
            frame_id: row.frame_id,
            from_id: self.end(entry.from.as_ref())?.or(row.from_id),
            to_id: self.end(entry.to.as_ref())?.or(row.to_id),
            page_id: row.page_id,
            ..new_input(row.id, found, body, rect, row.z.unwrap_or_default())
        });

        Ok(())
    }

    fn add(&mut self, entry: &DrawItem, kind: Option<BoardItemKind>) -> laravel::Result<()> {
        let Some(kind) = kind.filter(|kind| is_drawable(kind.stored())) else {
            invalid!(kind => KINDS);
        };
        let item_id = self.names.id(&entry.id)?;
        let mut body = BoardBody::default();
        match kind {
            BoardItemKind::Sticky => body.hue = Some(Hue::Amber),
            BoardItemKind::Shape => body.shape = Some(BoardShape::Box),
            BoardItemKind::Arrow => (body.line, body.heads) = (Some(LineStyle::Elbow), Some(ArrowHeads::End)),
            _ => {}
        }
        set_body(&mut body, entry)?;
        let ends = (self.end(entry.from.as_ref())?, self.end(entry.to.as_ref())?);
        if kind != BoardItemKind::Arrow {
            if ends != (None, None) {
                invalid!(from => "Only an arrow has ends.");
            }
            let frame_id = self.end(entry.frame.as_ref())?;
            self.added.push(Added {
                item_id,
                kind,
                body,
                frame_id,
            });

            return Ok(());
        }
        let (Some(from_id), Some(to_id)) = ends else {
            invalid!(from => "An arrow needs from and to.");
        };
        if self.drafts.contains(&from_id) && self.drafts.contains(&to_id) {
            self.blockers.push((from_id, to_id));
            self.without_item.insert(entry.id.clone());

            return Ok(());
        }
        self.links.push((from_id, to_id));
        self.z += 1.0;
        let nowhere = Rect {
            x: 0.0,
            y: 0.0,
            w: 0.0,
            h: 0.0,
        };
        self.upsert.push(BoardItemInput {
            from_id: Some(from_id),
            to_id: Some(to_id),
            page_id: self.page,
            ..new_input(item_id, kind, body, nowhere, self.z)
        });

        Ok(())
    }

    fn place_added(&mut self, removed: &[Uuid]) -> laravel::Result<()> {
        let first = self.pages.first().copied();
        let is_here = |row: &&PlanItem| {
            row.page_id.filter(|id| self.pages.contains(id)).or(first) == self.page && !removed.contains(&row.id)
        };
        let placed = placed_on(self.live.values().copied().filter(is_here));
        let is_frame_here = |frame_id: Uuid| {
            placed.contains_key(&frame_id)
                || self
                    .added
                    .iter()
                    .any(|added| added.item_id == frame_id && added.kind == BoardItemKind::Frame)
        };
        if !self.added.iter().filter_map(|added| added.frame_id).all(is_frame_here) {
            invalid!(frame => "Choose a frame on the same page.");
        }
        let node = |added: &Added| {
            let (w, h) = size_of(added.kind, added.body.text.as_deref().unwrap_or_default());

            Node {
                id: added.item_id,
                w,
                h,
                frame_id: added.frame_id,
            }
        };
        let is_frame = |added: &&Added| added.kind == BoardItemKind::Frame;
        let frames: Vec<Node> = self.added.iter().filter(is_frame).map(node).collect();
        let nodes: Vec<Node> = self.added.iter().filter(|added| !is_frame(added)).map(node).collect();
        let arrows = self.live.values().filter(|row| row.kind == PlanItemKind::Arrow);
        self.links.extend(arrows.filter_map(|row| row.from_id.zip(row.to_id)));

        let places = place(placed, &nodes, &frames, &self.links);
        for added in std::mem::take(&mut self.added) {
            let Some(&rect) = places.get(&added.item_id) else {
                continue;
            };
            self.z += 1.0;
            self.upsert.push(BoardItemInput {
                frame_id: added.frame_id,
                page_id: self.page,
                ..new_input(added.item_id, added.kind, added.body, rect, self.z)
            });
        }

        Ok(())
    }

    /// All blockers of each issue that an arrow now leads to, the ones it had too.
    fn blocked(&self) -> HashMap<Uuid, Vec<Uuid>> {
        let mut blocked: HashMap<Uuid, Vec<Uuid>> = HashMap::new();
        for &(from_id, to_id) in &self.blockers {
            let current = || {
                self.live
                    .values()
                    .filter(|row| row.kind == PlanItemKind::Arrow && row.to_id == Some(to_id))
                    .filter_map(|row| row.from_id.filter(|id| self.drafts.contains(id)))
                    .collect()
            };
            blocked.entry(to_id).or_insert_with(current).push(from_id);
        }

        blocked
    }
}

async fn set_blockers(
    plan: &mut Plan,
    blocked: &HashMap<Uuid, Vec<Uuid>>,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    for (&item_id, blocked_by) in blocked {
        let change = PlanItemChange {
            title: Sometimes::Missing,
            description: Sometimes::Missing,
            criteria: Sometimes::Missing,
            criterion: None,
            is_later: Sometimes::Missing,
            blocked_by: Sometimes::Present(blocked_by.clone()),
            epic_item_id: Sometimes::Missing,
            epic_id: Sometimes::Missing,
            position: Sometimes::Missing,
        };
        update_item(plan, item_id, &change, scope).await?;
    }

    Ok(())
}

/// Adds, changes and removes what an agent draws on one page, all or nothing.
pub async fn draw(
    workspace_id: Uuid,
    plan_id: Uuid,
    page_id: Option<Uuid>,
    entries: Vec<DrawItem>,
    remove: Vec<Uuid>,
    scope: &ProjectScope,
) -> laravel::Result<Value> {
    if entries.len() > MAX_ENTRIES || remove.len() > MAX_ENTRIES {
        invalid!(items => "Send at most 200 items and 200 ids to remove at once.");
    }

    db::transaction(async |tx| {
        lock_workspace(workspace_id).await?;
        let mut plan = find_plan(workspace_id, plan_id, scope, false).await?;
        let rows = board_rows(&plan).await?;
        let mut names = Names::default();
        for entry in &entries {
            names.add(&entry.id)?;
        }
        let mut drawing = Drawing::new(&rows, page_id, names)?;
        for &item_id in &remove {
            drawable(&drawing.live, item_id)?;
        }
        for entry in &entries {
            let kind = entry.kind.as_deref().map(|kind| word(kind, KINDS)).transpose()?;
            if Names::is_new(&entry.id) {
                drawing.add(entry, kind)?;
            } else {
                drawing.change(entry, kind)?;
            }
        }
        drawing.place_added(&remove)?;

        let blocked = drawing.blocked();
        let upsert = std::mem::take(&mut drawing.upsert);
        if !upsert.is_empty() || !remove.is_empty() {
            change_board(
                workspace_id,
                plan_id,
                BoardChange {
                    upsert,
                    remove: remove.clone(),
                    ..BoardChange::default()
                },
                scope,
            )
            .await?;
        }
        set_blockers(&mut plan, &blocked, scope).await?;
        if !blocked.is_empty() {
            save(tx, &mut plan, Action::Update).await?;
        }
        let ids: HashMap<&String, &Uuid> = drawing
            .names
            .added()
            .iter()
            .filter(|(name, _)| !drawing.without_item.contains(*name))
            .collect();

        Ok(json!({ "ids": ids, "blocked": blocked }))
    })
    .await
}

/// Gives a new screen of a plan its place on the first page, to the right of the last screen.
pub async fn place_screen(
    workspace_id: Uuid,
    plan_id: Uuid,
    mockup_id: Uuid,
    device: Device,
    scope: &ProjectScope,
) -> laravel::Result<()> {
    let plan = find_plan(workspace_id, plan_id, scope, false).await?;
    let rows = board_rows(&plan).await?;
    let pages = page_ids(&rows);
    let first = pages.first().copied();
    let on_page: Vec<&PlanItem> = rows
        .iter()
        .filter(|row| row.deleted_at.is_none() && row.page_id.filter(|id| pages.contains(id)).or(first) == first)
        .collect();
    let last_screen = on_page
        .iter()
        .filter(|row| row.kind == PlanItemKind::Screen)
        .max_by(|a, b| {
            let right = |row: &PlanItem| row.x.unwrap_or_default() + row.w.unwrap_or_default();

            right(a).total_cmp(&right(b))
        });

    let (w, h) = match device {
        Device::Phone => PHONE_SIZE,
        Device::Tablet => TABLET_SIZE,
        Device::Desktop => DESKTOP_SIZE,
    };
    let item_id = laravel::str::uuid();
    let node = Node {
        id: item_id,
        w,
        h: h + SCREEN_HEAD,
        frame_id: None,
    };
    let links: Vec<(Uuid, Uuid)> = last_screen.map(|screen| (screen.id, item_id)).into_iter().collect();
    let places = place(placed_on(on_page.iter().copied()), &[node], &[], &links);
    let Some(&room) = places.get(&item_id) else {
        return Ok(());
    };
    let rect = Rect {
        y: room.y + SCREEN_HEAD,
        h,
        ..room
    };
    let z = rows.iter().filter_map(|row| row.z).fold(0.0, f64::max) + 1.0;
    let item = BoardItemInput {
        mockup_id: Some(mockup_id),
        page_id: first,
        ..new_input(item_id, BoardItemKind::Screen, BoardBody::default(), rect, z)
    };
    change_board(
        workspace_id,
        plan_id,
        BoardChange {
            upsert: vec![item],
            ..BoardChange::default()
        },
        scope,
    )
    .await?;

    Ok(())
}
