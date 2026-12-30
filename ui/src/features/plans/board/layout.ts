import type { PlanIssue } from "../plans-data"
import type { BoardChange, BoardItem, Point } from "./board-data"
import { heldFrames } from "./board-edits"
import { type Box, boundsOf, CARD_SIZE, roomOf, SCREEN_HEAD, type Size, snap } from "./geometry"

const LAYER_GAP = 80
const ROW_GAP = 48
const BLOCK_GAP = 64
const LOOSE_GAP = 32
const LOOSE_ROW_WIDTH = 1200
const CARD_GAP = 16
const COLUMN_GAP = 48
const COLUMN_HEAD = 40

const COLUMN_TITLES = ["Start now", "Next", "Then"]
const LAST_COLUMN = COLUMN_TITLES.length - 1

export type IssueColumn = Point & { title: string }
export type IssuePlaces = { columns: IssueColumn[]; places: ReadonlyMap<string, Point> }

type Link = { from: string; to: string }
type Placed = { id: string; box: Box }

/** How many issues in a row have to be done before this one can start. */
function depthsOf(issues: readonly PlanIssue[]): ReadonlyMap<string, number> {
    const open = new Map(
        issues
            .filter(({ issue }) => issue?.status.category !== "completed")
            .map((issue) => [issue.plan_item_id, issue]),
    )
    const depths = new Map<string, number>()
    const depthOf = (issue: PlanIssue): number => {
        const known = depths.get(issue.plan_item_id)
        if (known !== undefined) return known
        // Stands in while its blockers are read, so two issues that block each other end the walk.
        depths.set(issue.plan_item_id, 0)
        const blockers = issue.blocked_by.flatMap((id) => open.get(id) ?? [])
        const depth = Math.max(0, ...blockers.map((blocker) => depthOf(blocker) + 1))
        depths.set(issue.plan_item_id, depth)
        return depth
    }
    for (const issue of issues) depthOf(issue)
    return depths
}

type IssuePlacesInput = {
    issues: readonly PlanIssue[]
    /** What is on the first page. */
    items: readonly BoardItem[]
    /** What has a place on any page. */
    placed: ReadonlySet<string>
    boxOf: (item: BoardItem) => Box
}

/** The first place from the top of the board where a block of this size covers nothing. */
function freeTop({ w, h }: Size, boxes: readonly Box[]): number {
    const inTheWay = boxes.filter(({ x, w: width }) => x < w + BLOCK_GAP && x + width > -BLOCK_GAP)
    let top = 0
    for (const box of inTheWay.sort((a, b) => a.y - b.y))
        if (box.y < top + h + BLOCK_GAP && box.y + box.h > top - BLOCK_GAP) top = snap(box.y + box.h + BLOCK_GAP)
    return top
}

/** The issues that nobody placed on the board stand in columns on the first page, and make way for what is drawn there. */
export function issuePlaces({ issues, items, placed, boxOf }: IssuePlacesInput): IssuePlaces {
    const depths = depthsOf(issues)
    const columns = COLUMN_TITLES.map((title, column) => ({
        title,
        x: column * (CARD_SIZE.w + COLUMN_GAP),
        inColumn: issues
            .filter(({ plan_item_id: id }) => !placed.has(id) && Math.min(depths.get(id) ?? 0, LAST_COLUMN) === column)
            .sort((a, b) => Number(a.is_later) - Number(b.is_later)),
    })).filter(({ inColumn }) => inColumn.length > 0)

    const rows = Math.max(0, ...columns.map(({ inColumn }) => inColumn.length))
    const size = { w: (columns.at(-1)?.x ?? 0) + CARD_SIZE.w, h: COLUMN_HEAD + rows * (CARD_SIZE.h + CARD_GAP) }
    const drawn = items.filter(({ kind }) => kind !== "issue" && kind !== "arrow")
    const y = freeTop(
        size,
        drawn.map((item) => roomOf(item.kind, boxOf(item))),
    )

    return {
        columns: columns.map(({ title, x }) => ({ title, x, y })),
        places: new Map(
            columns.flatMap(({ x, inColumn }) =>
                inColumn.map(({ plan_item_id }, row) => {
                    const at = { x, y: y + COLUMN_HEAD + row * (CARD_SIZE.h + CARD_GAP) }
                    return [plan_item_id, at] as const
                }),
            ),
        ),
    }
}

function connectedGroups(nodes: readonly Placed[], links: readonly Link[]): Placed[][] {
    const left = new Map(nodes.map((node) => [node.id, node]))
    const groups: Placed[][] = []
    for (const start of nodes) {
        if (!left.delete(start.id)) continue
        const group = [start]
        // An array visits what is added while it is read.
        for (const { id } of group)
            for (const { from, to } of links) {
                const next = left.get(from === id ? to : to === id ? from : "")
                if (next && left.delete(next.id)) group.push(next)
            }
        groups.push(group)
    }
    return groups
}

/** The links without the ones that lead back to an earlier step. */
function withoutLoops(nodes: readonly Placed[], links: readonly Link[]): Link[] {
    const state = new Map<string, "open" | "done">()
    const forward: Link[] = []
    const walk = (id: string) => {
        state.set(id, "open")
        for (const link of links.filter(({ from }) => from === id)) {
            if (state.get(link.to) === "open") continue
            forward.push(link)
            if (!state.has(link.to)) walk(link.to)
        }
        state.set(id, "done")
    }
    const isStart = ({ id }: Placed) => !links.some(({ to }) => to === id)
    for (const { id } of [...nodes.filter(isStart), ...nodes]) if (!state.has(id)) walk(id)
    return forward
}

/** Puts one connected flow in layers from left to right, with its top left corner at `origin`. */
function layoutFlow(nodes: readonly Placed[], links: readonly Link[], origin: Point): Placed[] {
    const forward = withoutLoops(nodes, links)
    const layerOf = new Map<string, number>()
    const findLayer = (id: string): number => {
        const known = layerOf.get(id)
        if (known !== undefined) return known
        const layer = Math.max(0, ...forward.filter(({ to }) => to === id).map(({ from }) => findLayer(from) + 1))
        layerOf.set(id, layer)
        return layer
    }
    const layers: Placed[][] = []
    for (const node of nodes) {
        const layer = findLayer(node.id)
        layers[layer] = [...(layers[layer] ?? []), node]
    }

    const heightOf = (layer: readonly Placed[]) =>
        layer.reduce((sum, { box }) => sum + box.h, (layer.length - 1) * ROW_GAP)
    const middle = Math.max(...layers.map(heightOf)) / 2
    const middleOf = new Map<string, number>()
    let x = origin.x

    return layers.flatMap((layer) => {
        const parentsMiddle = ({ id, box }: Placed) => {
            const parents = forward.filter(({ to }) => to === id).flatMap(({ from }) => middleOf.get(from) ?? [])
            return parents.length > 0 ? parents.reduce((sum, y) => sum + y, 0) / parents.length : box.y
        }
        const rows = layer
            .map((node) => ({ node, order: parentsMiddle(node) }))
            .sort((a, b) => a.order - b.order || a.node.box.y - b.node.box.y)
        let y = origin.y + middle - heightOf(layer) / 2
        const placed = rows.map(({ node: { id, box } }) => {
            middleOf.set(id, y + box.h / 2)
            const at = { id, box: { ...box, x: snap(x), y: snap(y) } }
            y += box.h + ROW_GAP
            return at
        })
        x += Math.max(...layer.map(({ box }) => box.w)) + LAYER_GAP
        return placed
    })
}

/** Puts what no arrow touches in rows, starting at `origin`. */
function layoutLoose(nodes: readonly Placed[], origin: Point): Placed[] {
    let { x, y } = origin
    let rowHeight = 0
    return nodes.map(({ id, box }) => {
        if (x > origin.x && x + box.w > origin.x + LOOSE_ROW_WIDTH) {
            x = origin.x
            y += rowHeight + LOOSE_GAP
            rowHeight = 0
        }
        const at = { id, box: { ...box, x: snap(x), y: snap(y) } }
        x += box.w + LOOSE_GAP
        rowHeight = Math.max(rowHeight, box.h)
        return at
    })
}

const canTidy = ({ kind, body, frame_id }: BoardItem) =>
    !body.is_locked && frame_id === null && !["arrow", "ink"].includes(kind)

/** Tidies the whole page, or only the items in `ids`. On a page with columns the issue cards go back to them. */
export function tidyBoard(
    items: readonly BoardItem[],
    boxOf: (item: BoardItem) => Box,
    hasColumns: boolean,
    ids?: ReadonlySet<string>,
): BoardChange {
    const isMeant = ({ plan_item_id }: BoardItem) => !ids || ids.has(plan_item_id)
    const goesBack = ({ kind }: BoardItem) => hasColumns && kind === "issue"
    const held = heldFrames(items)
    const nodes = items
        .filter((item) => canTidy(item) && !held.has(item.plan_item_id) && !goesBack(item) && isMeant(item))
        .map((item) => ({ id: item.plan_item_id, box: roomOf(item.kind, boxOf(item)) }))
    const known = new Set(nodes.map(({ id }) => id))
    // An arrow to something in a frame moves the frame.
    const blockOf = new Map(items.map(({ plan_item_id, frame_id }) => [plan_item_id, frame_id ?? plan_item_id]))
    const links = items.flatMap(({ from_id, to_id }) => {
        const from = blockOf.get(from_id ?? "")
        const to = blockOf.get(to_id ?? "")
        return from && to && from !== to && known.has(from) && known.has(to) ? [{ from, to }] : []
    })
    const remove = items.filter((item) => goesBack(item) && isMeant(item)).map(({ plan_item_id }) => plan_item_id)
    if (nodes.length === 0) return { upsert: [], remove }

    const { x, y } = boundsOf(nodes.map(({ box }) => box))
    const groups = connectedGroups(nodes, links)
    let bottom = y
    const placed: Placed[] = []
    for (const group of groups.filter(({ length }) => length > 1)) {
        const flow = layoutFlow(group, links, { x, y: bottom })
        const area = boundsOf(flow.map(({ box }) => box))
        placed.push(...flow)
        bottom = area.y + area.h + BLOCK_GAP
    }
    placed.push(...layoutLoose(groups.filter(({ length }) => length === 1).flat(), { x, y: bottom }))

    const itemOf = new Map(items.map((item) => [item.plan_item_id, item]))
    const moves = new Map(placed.map(({ id, box }) => [id, box]))
    const upsert = items.flatMap((item) => {
        const own = moves.get(item.plan_item_id)
        if (own) {
            const y = own.y + (item.kind === "screen" ? SCREEN_HEAD : 0)
            return own.x === item.x && y === item.y ? [] : [{ ...item, x: own.x, y }]
        }
        const frame = itemOf.get(item.frame_id ?? "")
        const target = frame && moves.get(frame.plan_item_id)
        if (!frame || !target || (target.x === frame.x && target.y === frame.y)) return []
        return [{ ...item, x: item.x + target.x - frame.x, y: item.y + target.y - frame.y }]
    })
    return { upsert, remove }
}
