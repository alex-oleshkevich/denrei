use std::collections::{HashMap, HashSet};

use laravel::str::Uuid;

// The sizes of the board in `ui/src/features/plans/board/{layout,geometry}.ts`.
const GRID: f64 = 16.0;
const LAYER_GAP: f64 = 80.0;
const ROW_GAP: f64 = 48.0;
const BLOCK_GAP: f64 = 64.0;
const LOOSE_GAP: f64 = 32.0;
const LOOSE_ROW_WIDTH: f64 = 1200.0;
const FRAME_HEAD: f64 = 40.0;
const FRAME_PADDING: f64 = 24.0;

#[derive(Clone, Copy)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    fn overlaps(self, other: Self) -> bool {
        self.x < other.x + other.w
            && other.x < self.x + self.w
            && self.y < other.y + other.h
            && other.y < self.y + self.h
    }
}

/// Something new, not yet at a place.
#[derive(Clone, Copy)]
pub struct Node {
    pub id: Uuid,
    pub w: f64,
    pub h: f64,
    pub frame_id: Option<Uuid>,
}

/// What moves as one: a single node, or a new frame with its new members.
struct Unit {
    /// Each with its place inside the unit.
    members: Vec<(Uuid, Rect)>,
    w: f64,
    h: f64,
}

// Up, never down, so the room between two items never gets smaller.
fn snap(value: f64) -> f64 {
    (value / GRID).ceil() * GRID
}

fn hit(spot: Rect, placed: &HashMap<Uuid, Rect>) -> Option<Rect> {
    placed.values().copied().find(|other| spot.overlaps(*other))
}

fn push_down(mut spot: Rect, placed: &HashMap<Uuid, Rect>) -> Rect {
    while let Some(other) = hit(spot, placed) {
        spot.y = snap(other.y + other.h + GRID);
    }

    spot
}

/// The first free place inside a frame, row by row.
fn spot_inside(frame: Rect, node: Node, placed: &HashMap<Uuid, Rect>) -> Option<Rect> {
    let left = snap(frame.x + FRAME_PADDING);
    let right = frame.x + frame.w - FRAME_PADDING;
    let bottom = frame.y + frame.h - FRAME_PADDING;
    let mut spot = Rect {
        x: left,
        y: snap(frame.y + FRAME_HEAD),
        w: node.w,
        h: node.h,
    };

    while spot.y + spot.h <= bottom {
        let mut next_y = f64::INFINITY;
        while spot.x + spot.w <= right {
            let Some(other) = hit(spot, placed) else {
                return Some(spot);
            };
            next_y = next_y.min(snap(other.y + other.h + GRID));
            spot.x = snap(other.x + other.w + GRID);
        }
        if next_y.is_infinite() {
            break;
        }
        (spot.x, spot.y) = (left, next_y);
    }

    None
}

/// Depth first, so a node comes into `order` after everything it leads to.
fn walk(node: usize, links: &[(usize, usize)], seen: &mut [Option<bool>], order: &mut Vec<usize>) {
    seen[node] = Some(false);
    for &(_, to) in links.iter().filter(|(from, _)| *from == node) {
        if seen[to].is_none() {
            walk(to, links, seen, order);
        }
    }
    seen[node] = Some(true);
    order.push(node);
}

/// One connected flow in layers from left to right. Returns its height.
fn layout_flow(
    group: &[usize],
    sizes: &[(f64, f64)],
    links: &[(usize, usize)],
    top: f64,
    out: &mut [(f64, f64)],
) -> f64 {
    let mut seen = vec![None; sizes.len()];
    let mut order = Vec::new();
    let is_start = |node: &usize| !links.iter().any(|(_, to)| to == node);
    for &node in group.iter().filter(|node| is_start(node)).chain(group) {
        if seen[node].is_none() {
            walk(node, links, &mut seen, &mut order);
        }
    }

    // A link to a node that comes later in `order` closes a loop, and is left out.
    let mut finished = vec![0; sizes.len()];
    for (index, &node) in order.iter().enumerate() {
        finished[node] = index;
    }
    let mut layers = vec![0; sizes.len()];
    for &node in order.iter().rev() {
        for &(_, to) in links
            .iter()
            .filter(|(from, to)| *from == node && finished[*to] < finished[node])
        {
            layers[to] = layers[to].max(layers[node] + 1);
        }
    }

    let (mut x, mut height) = (0.0_f64, 0.0_f64);
    let last = group.iter().map(|&node| layers[node]).max().unwrap_or_default();
    for layer in 0..=last {
        let (mut y, mut width) = (top, 0.0_f64);
        for &node in group.iter().filter(|&&node| layers[node] == layer) {
            out[node] = (x, y);
            y = snap(y + sizes[node].1 + ROW_GAP);
            width = width.max(sizes[node].0);
        }
        height = height.max(y - ROW_GAP - top);
        x = snap(x + width + LAYER_GAP);
    }

    height
}

/// Places boxes from the origin: connected ones as flows under each other, then the rest in rows.
fn arrange(sizes: &[(f64, f64)], links: &[(usize, usize)]) -> Vec<(f64, f64)> {
    let mut out = vec![(0.0, 0.0); sizes.len()];
    let mut grouped = vec![false; sizes.len()];
    let mut loose = Vec::new();
    let mut top = 0.0;

    for start in 0..sizes.len() {
        if grouped[start] {
            continue;
        }
        grouped[start] = true;
        let mut group = vec![start];
        let mut next = 0;
        while let Some(&node) = group.get(next) {
            next += 1;
            for &(from, to) in links {
                let other = if from == node {
                    to
                } else if to == node {
                    from
                } else {
                    continue;
                };
                if !grouped[other] {
                    grouped[other] = true;
                    group.push(other);
                }
            }
        }
        if group.len() == 1 {
            loose.push(start);
            continue;
        }
        group.sort_unstable();
        top = snap(top + layout_flow(&group, sizes, links, top, &mut out) + BLOCK_GAP);
    }

    let (mut x, mut y, mut row_height) = (0.0_f64, top, 0.0_f64);
    for node in loose {
        let (w, h) = sizes[node];
        if x > 0.0 && x + w > LOOSE_ROW_WIDTH {
            (x, y, row_height) = (0.0, snap(y + row_height + LOOSE_GAP), 0.0);
        }
        out[node] = (x, y);
        x = snap(x + w + LOOSE_GAP);
        row_height = row_height.max(h);
    }

    out
}

/// The links of the nodes among `ids`, by their index there.
fn links_among(ids: &[Uuid], links: &[(Uuid, Uuid)]) -> Vec<(usize, usize)> {
    let index: HashMap<Uuid, usize> = ids.iter().enumerate().map(|(index, id)| (*id, index)).collect();

    links
        .iter()
        .filter_map(|(from, to)| Some((*index.get(from)?, *index.get(to)?)))
        .filter(|(from, to)| from != to)
        .collect()
}

fn frame_unit(frame: Node, members: &[Node], links: &[(Uuid, Uuid)]) -> Unit {
    let ids: Vec<Uuid> = members.iter().map(|member| member.id).collect();
    let sizes: Vec<(f64, f64)> = members.iter().map(|member| (member.w, member.h)).collect();
    let offsets = arrange(&sizes, &links_among(&ids, links));
    let (mut w, mut h) = (frame.w, frame.h);
    let mut inside = Vec::with_capacity(members.len() + 1);
    for (member, (x, y)) in members.iter().zip(offsets) {
        let (x, y) = (snap(x + FRAME_PADDING), snap(y + FRAME_HEAD));
        w = w.max(snap(x + member.w + FRAME_PADDING));
        h = h.max(snap(y + member.h + FRAME_PADDING));
        inside.push((
            member.id,
            Rect {
                x,
                y,
                w: member.w,
                h: member.h,
            },
        ));
    }
    inside.push((frame.id, Rect { x: 0.0, y: 0.0, w, h }));

    Unit { members: inside, w, h }
}

fn put(unit: &Unit, at: Rect, placed: &mut HashMap<Uuid, Rect>, found: &mut HashMap<Uuid, Rect>) {
    for &(id, offset) in &unit.members {
        let rect = Rect {
            x: at.x + offset.x,
            y: at.y + offset.y,
            ..offset
        };
        placed.insert(id, rect);
        found.insert(id, rect);
    }
}

/// What joins a frame that is there already goes inside it, or below it when it is full. Returns the other nodes.
fn place_members(nodes: &[Node], placed: &mut HashMap<Uuid, Rect>, found: &mut HashMap<Uuid, Rect>) -> Vec<Node> {
    let mut rest = Vec::new();
    for &node in nodes {
        let Some((frame_id, frame)) = node.frame_id.and_then(|id| Some((id, *placed.get(&id)?))) else {
            rest.push(node);
            continue;
        };
        let mut others = placed.clone();
        others.remove(&frame_id);
        let spot = spot_inside(frame, node, &others).unwrap_or_else(|| {
            let below = Rect {
                x: frame.x,
                y: snap(frame.y + frame.h + GRID),
                w: node.w,
                h: node.h,
            };
            push_down(below, placed)
        });
        placed.insert(node.id, spot);
        found.insert(node.id, spot);
    }

    rest
}

fn units_of(nodes: &[Node], frames: &[Node], links: &[(Uuid, Uuid)]) -> Vec<Unit> {
    let mut units: Vec<Unit> = frames
        .iter()
        .map(|&frame| {
            let members: Vec<Node> = nodes
                .iter()
                .copied()
                .filter(|node| node.frame_id == Some(frame.id))
                .collect();
            frame_unit(frame, &members, links)
        })
        .collect();
    let framed: HashSet<Uuid> = units
        .iter()
        .flat_map(|unit| unit.members.iter().map(|(id, _)| *id))
        .collect();
    units.extend(nodes.iter().filter(|node| !framed.contains(&node.id)).map(|node| Unit {
        members: vec![(
            node.id,
            Rect {
                x: 0.0,
                y: 0.0,
                w: node.w,
                h: node.h,
            },
        )],
        w: node.w,
        h: node.h,
    }));

    units
}

/// What an arrow ties to something with a place goes to the right of it, one step at a time.
fn place_beside(
    units: &mut Vec<Unit>,
    links: &[(Uuid, Uuid)],
    top: f64,
    placed: &mut HashMap<Uuid, Rect>,
    found: &mut HashMap<Uuid, Rect>,
) {
    let has = |unit: &Unit, id: Uuid| unit.members.iter().any(|(member, _)| *member == id);
    loop {
        let next = units.iter().enumerate().find_map(|(index, unit)| {
            let anchor = links.iter().find_map(|&(from, to)| {
                let other = if has(unit, from) {
                    to
                } else if has(unit, to) {
                    from
                } else {
                    return None;
                };
                placed.get(&other).copied()
            })?;
            Some((index, anchor))
        });
        let Some((index, anchor)) = next else { break };
        let unit = units.remove(index);
        let beside = Rect {
            x: snap(anchor.x + anchor.w + LAYER_GAP),
            y: anchor.y.max(top),
            w: unit.w,
            h: unit.h,
        };
        put(&unit, push_down(beside, placed), placed, found);
    }
}

/// One block below everything.
fn place_below(
    units: &[Unit],
    links: &[(Uuid, Uuid)],
    top: f64,
    placed: &mut HashMap<Uuid, Rect>,
    found: &mut HashMap<Uuid, Rect>,
) {
    let unit_of: HashMap<Uuid, usize> = units
        .iter()
        .enumerate()
        .flat_map(|(index, unit)| unit.members.iter().map(move |(id, _)| (*id, index)))
        .collect();
    let between: Vec<(usize, usize)> = links
        .iter()
        .filter_map(|(from, to)| Some((*unit_of.get(from)?, *unit_of.get(to)?)))
        .filter(|(from, to)| from != to)
        .collect();
    let sizes: Vec<(f64, f64)> = units.iter().map(|unit| (unit.w, unit.h)).collect();
    let left = placed.values().map(|rect| rect.x).reduce(f64::min).map_or(0.0, snap);
    let start = placed
        .values()
        .map(|rect| rect.y + rect.h)
        .reduce(f64::max)
        .map_or(0.0, |bottom| snap(bottom + BLOCK_GAP).max(top));
    for (unit, (x, y)) in units.iter().zip(arrange(&sizes, &between)) {
        let at = Rect {
            x: left + x,
            y: start + y,
            w: unit.w,
            h: unit.h,
        };
        put(unit, at, placed, found);
    }
}

/// The places of the new `nodes` and `frames`. Outside a frame nothing goes above `top`. `placed` is what the page has,
/// and `links` are the arrows.
pub fn place(
    mut placed: HashMap<Uuid, Rect>,
    nodes: &[Node],
    frames: &[Node],
    links: &[(Uuid, Uuid)],
    top: f64,
) -> HashMap<Uuid, Rect> {
    let mut found = HashMap::new();
    let rest = place_members(nodes, &mut placed, &mut found);
    let mut units = units_of(&rest, frames, links);
    place_beside(&mut units, links, top, &mut placed, &mut found);
    place_below(&units, links, top, &mut placed, &mut found);

    found
}
