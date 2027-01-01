import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { toast } from "@denrei/kit/components/ui/toast"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { Mockup } from "../design/design-types"
import { PLAN_TITLE_MAX_LENGTH } from "../PlanRow"
import { waitingFor } from "../plan-order"
import type { PlanIssue } from "../plans-data"
import { type Board, withSelected } from "./board"
import { type BoardBody, type BoardItem, isEmptyChange, NO_CHANGE, type Point } from "./board-data"
import {
    blockerOfArrow,
    copyItems,
    flowTemplate,
    frameAround,
    isDraft,
    newItem,
    patchBody,
    removeItems,
    reorderItems,
    resizeText,
    stickiesFromText,
    topOf,
    withContents,
} from "./board-edits"
import type { PlanStep } from "./board-history"
import type { BoardScreens } from "./board-screens"
import { kindLabel, labelOf, nameOfScreen } from "./flow-nodes"
import {
    type Box,
    boundsOf,
    CARD_SIZE,
    clearRight,
    freeSpot,
    GRID,
    readableSize,
    roomOf,
    SCREEN_GAP,
    snap,
    withArrowRoom,
} from "./geometry"
import { tidyBoard } from "./layout"

const COPY_SHIFT = 32
const MIN_SIZE = 2 * GRID
const TEMPLATE_WIDTH = 1200

export type BoardActions = ReturnType<typeof createBoardActions>

export type BoardSelection = {
    ids: readonly string[]
    items: BoardItem[]
    /** The same items without the locked ones. */
    free: BoardItem[]
    issues: PlanIssue[]
    blockers: { from: string; to: string }[]
}

const idsOf = (items: readonly { plan_item_id: string }[]) => new Set(items.map(({ plan_item_id }) => plan_item_id))

/** The first line becomes the title. What does not fit into one goes to the description. */
function issueTextOf(text: string) {
    const [line = "", ...rest] = text.trim().split("\n")
    const isLong = line.length > PLAN_TITLE_MAX_LENGTH
    const end = isLong ? line.lastIndexOf(" ", PLAN_TITLE_MAX_LENGTH) : line.length
    const cut = end > 0 ? end : PLAN_TITLE_MAX_LENGTH
    return {
        title: line.slice(0, cut).trim(),
        description: [line.slice(cut).trim(), ...rest].join("\n").trim(),
    }
}

/** What the menus, the keys and the bar do with the selection and with the whole board. */
export function createBoardActions(board: Board, screens: BoardScreens) {
    const { ui, items, plan } = board
    let clipboard: { text: string; items: BoardItem[]; mockups: Mockup[] } | undefined

    const selection = (): BoardSelection => {
        const { selectedIds: ids } = ui.get()
        const isSelected = new Set(ids)
        const selected = items().filter(({ plan_item_id, kind }) => kind !== "issue" && isSelected.has(plan_item_id))
        return {
            ids,
            items: selected,
            free: selected.filter(({ body }) => !body.is_locked),
            issues: plan().issues.filter(({ plan_item_id }) => isSelected.has(plan_item_id)),
            blockers: ids.flatMap((id) => blockerOfArrow(id) ?? []),
        }
    }

    const setBody = (body: BoardBody) => {
        const ids = idsOf(selection().items)
        void board.edit(body.size ? resizeText(items(), ids, body.size) : patchBody(items(), ids, body))
    }
    const nameOf = (item: BoardItem) => {
        const mockup = screens.mockupOf(item.mockup_id)
        return mockup ? nameOfScreen(mockup) : labelOf(item)
    }

    const remove = () => {
        const { free, issues, blockers } = selection()
        const drafts = issues.filter(isDraft)
        const change = removeItems(items(), idsOf([...free, ...drafts]))
        const freed = [...new Set(blockers.map(({ to }) => to))].flatMap((id) => {
            const from = blockers.filter((blocker) => blocker.to === id).map((blocker) => blocker.from)
            const issue = board.issueOf(id)
            if (!issue || drafts.includes(issue)) return []
            return board.changeStep(id, { blockers: { add: [], remove: from } })
        })
        const steps = [...freed, ...drafts.map(board.removeStep)]
        if (isEmptyChange(change) && steps.length === 0) return
        board.endTwin()
        void board.edit(change, { plan: steps, select: [] })
        board.focus()
    }

    /** The selection without the components. An arrow to what is not in it gets a loose end where it is drawn. */
    const copyable = () => {
        const isComponent = ({ mockup_id }: BoardItem) => screens.mockupOf(mockup_id)?.kind === "component"
        const copied = withContents(items(), new Set(selection().ids)).filter((item) => !isComponent(item))
        const ids = idsOf(copied)
        const isLeft = (id: string | null) => id !== null && !ids.has(id)
        return copied.map((item) => {
            const { from_id, to_id } = item
            if (!isLeft(from_id) && !isLeft(to_id)) return item
            const { from, to } = board.lineOf(item)
            return {
                ...item,
                ...from,
                w: to.x - from.x,
                h: to.y - from.y,
                from_id: isLeft(from_id) ? null : from_id,
                to_id: isLeft(to_id) ? null : to_id,
            }
        })
    }

    /** Only when all that would go is also on the clipboard. */
    const canCut = () => {
        const { free, issues, blockers } = selection()
        const ids = idsOf(copyable())
        const isCopied = ({ plan_item_id, kind }: BoardItem) => ids.has(plan_item_id) && kind !== "screen"
        return free.length > 0 && free.every(isCopied) && blockers.length === 0 && !issues.some(isDraft)
    }

    /** `spotFor` gets the place of the copied items once the screens are made, and gives the one of the copies. */
    const addCopies = async (copied: BoardItem[], spotFor: (area: Box) => Point, mockups?: readonly Mockup[]) => {
        const upsert = await screens.withOwnScreens(copyItems(items(), copied), mockups)
        if (upsert.length === 0) return
        const loose = copied.filter(({ from_id, to_id }) => !from_id && !to_id)
        const area = boundsOf(loose.map((item) => roomOf(item.kind, board.boxOfItem(item))))
        const spot = spotFor(area)
        const [dx, dy] = [snap(spot.x - area.x), snap(spot.y - area.y)]
        void board.add(upsert.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy })))
        const screen = upsert.find(({ kind }) => kind === "screen")
        if (screen) requestAnimationFrame(() => screens.show(screen.plan_item_id))
    }

    const copyText = (copied: readonly BoardItem[]) => {
        const things = copied.filter(({ kind }) => kind !== "arrow")
        return (things.length > 0 ? things : copied)
            .map(
                (item) =>
                    item.body.text || item.body.target?.title || (item.mockup_id ? nameOf(item) : kindLabel(item)),
            )
            .join("\n")
    }

    const copy = () => {
        const copied = copyable()
        if (copied.length === 0) return
        board.editor.dropCopied()
        const mockups = copied.flatMap(({ mockup_id }) => screens.mockupOf(mockup_id) ?? [])
        clipboard = { text: copyText(copied), items: copied, mockups }
        void copyToClipboard(clipboard.text, copied.length > 1 ? "selection" : "item")
    }

    const paste = (text: string, at: Point = board.viewCenter()) => {
        if (clipboard && (text === clipboard.text || !text))
            return void addCopies(
                clipboard.items,
                ({ w, h }) => ({ x: at.x - w / 2, y: at.y - h / 2 }),
                clipboard.mockups,
            )
        if (!text.trim()) return
        void board.add(stickiesFromText(text, at, topOf(items()), readableSize(board.rf.getZoom())))
    }

    /** Tidies what is selected when that is more than one item, or else the whole board. */
    const tidy = () => {
        const { selectedIds } = ui.get()
        const isPart = selectedIds.length > 1
        const change = tidyBoard(
            items(),
            board.boxOfItem,
            board.page() === board.pages()[0],
            isPart ? new Set(selectedIds) : undefined,
        )
        if (isEmptyChange(change)) {
            toast.add({ title: "Already tidy" })
            return
        }
        if (!isPart) board.fitNext()
        void board.edit(change)
    }

    /** Turns the selected notes and shapes into draft issues that stand where the notes stood. */
    const convert = () => {
        const notes = selection().free.filter(({ kind, body }) => (kind === "sticky" || kind === "shape") && body.text)
        board.withEpic((epic_item_id, epicSteps) => {
            const top = topOf(items())
            const places = notes.map((note, index) =>
                newItem("issue", {}, { x: note.x, y: note.y, ...CARD_SIZE }, top + index),
            )
            // A card covers nothing that stays. Arrows follow their ends, and a frame is there to hold cards.
            const converted = idsOf(notes)
            const taken = items()
                .filter((item) => item.kind !== "arrow" && item.kind !== "frame" && !converted.has(item.plan_item_id))
                .map((item) => ({ id: item.plan_item_id, box: roomOf(item.kind, board.boxOfItem(item)) }))
            const arrows = items().filter(({ kind }) => kind === "arrow")
            const isTied = (a: string, b: string) =>
                arrows.some(({ from_id, to_id }) => (from_id === a && to_id === b) || (from_id === b && to_id === a))
            // Left to right, so that the cards keep the order of their notes.
            const cards = places.map((place, index) => ({ place, id: notes[index]?.plan_item_id ?? "" }))
            for (const { place, id } of cards.sort((a, b) => a.place.x - b.place.x)) {
                const others = taken.map((other) => (isTied(id, other.id) ? withArrowRoom(other.box) : other.box))
                place.x = clearRight(place, others).x
                taken.push({ id, box: place })
            }
            const issueIds = new Map(notes.map((note, index) => [note.plan_item_id, places[index]?.plan_item_id ?? ""]))
            const issues = notes.map((note): PlanIssue => {
                return {
                    plan_item_id: issueIds.get(note.plan_item_id) ?? "",
                    epic_item_id,
                    ...issueTextOf(note.body.text ?? ""),
                    criteria: [],
                    is_later: false,
                    blocked_by: [],
                    issue: null,
                }
            })

            // An arrow that now ties two issues becomes the blocker. One to anything else stays an arrow.
            const all = [...plan().issues.map((issue) => ({ ...issue, blocked_by: [...issue.blocked_by] })), ...issues]
            const blockersOf = new Map<string, string[]>()
            const kept: BoardItem[] = []
            for (const arrow of arrows) {
                const from = issueIds.get(arrow.from_id ?? "")
                const to = issueIds.get(arrow.to_id ?? "")
                if (!from && !to) continue
                const [from_id, to_id] = [from ?? arrow.from_id, to ?? arrow.to_id]
                const blocker = all.find(({ plan_item_id }) => plan_item_id === from_id)
                const blocked = all.find(({ plan_item_id }) => plan_item_id === to_id)
                if (!blocker || !blocked) kept.push({ ...arrow, from_id, to_id })
                else if (
                    !blocked.blocked_by.includes(blocker.plan_item_id) &&
                    !waitingFor(all, blocked.plan_item_id).has(blocker.plan_item_id)
                ) {
                    blocked.blocked_by.push(blocker.plan_item_id)
                    blockersOf.set(blocked.plan_item_id, [
                        ...(blockersOf.get(blocked.plan_item_id) ?? []),
                        blocker.plan_item_id,
                    ])
                }
            }

            const newIds = idsOf(issues)
            const steps = all.flatMap(({ plan_item_id, description }): PlanStep[] => {
                const add = blockersOf.get(plan_item_id)
                const change = {
                    ...(newIds.has(plan_item_id) && description && { description }),
                    ...(add && { blockers: { add, remove: [] } }),
                }
                return Object.keys(change).length > 0 ? [board.changeStep(plan_item_id, change)] : []
            })
            const added = issues.map(({ plan_item_id, title, description }) =>
                board.addStep({ kind: "issue", plan_item_id, title, epic_item_id }, description),
            )
            const gone = removeItems(items(), idsOf(notes))
            const keptIds = idsOf(kept)
            void board.edit(
                { upsert: [...places, ...kept], remove: gone.remove.filter((id) => !keptIds.has(id)) },
                { plan: [...epicSteps, ...added, ...steps], select: places.map(({ plan_item_id }) => plan_item_id) },
            )
            board.focus()
        })
    }

    return {
        selection,
        canCopy: () => copyable().length > 0,
        canCut,
        setBody,
        remove,
        copy,
        paste,
        convert,
        tidy,
        cut: () => {
            copy()
            remove()
        },
        duplicate: () => {
            const originals = copyable()
            const hasScreen = originals.some(({ kind }) => kind === "screen")
            return addCopies(originals, (area) =>
                // A copy of a screen would cover half of it, so it goes beside.
                hasScreen
                    ? freeSpot({ ...area, x: area.x + area.w + SCREEN_GAP }, board.boxes(), "right")
                    : { x: area.x + COPY_SHIFT, y: area.y + COPY_SHIFT },
            )
        },
        setHue: (hue: Hue | undefined) => {
            const { items: selected } = selection()
            const lastHues = { ...ui.get().lastHues }
            for (const { kind } of selected) lastHues[kind] = hue
            ui.set({ lastHues })
            setBody({ hue })
        },
        toggleLock: () => setBody({ is_locked: selection().free.length > 0 }),
        reorder: (toFront: boolean) => void board.edit(reorderItems(items(), idsOf(selection().items), toFront)),
        frame: () => {
            const { free } = selection()
            const framed = free.filter(({ from_id, to_id }) => !from_id && !to_id)
            const upsert = frameAround(
                items(),
                idsOf(framed),
                framed.map((item) => roomOf(item.kind, board.boxOfItem(item))),
            )
            const [frame] = upsert
            if (frame) void board.add(upsert, { select: [frame.plan_item_id], editingId: frame.plan_item_id })
        },
        /** The arrow goes from the one that is further left, or further up. */
        connect: () => {
            const [from, to] = [...ui.get().selectedIds]
                .flatMap((id) => {
                    const box = board.boxOf(id)
                    return box ? [{ id, box }] : []
                })
                .sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y)
            if (from && to) board.connect({ id: from.id }, { id: to.id })
        },
        selectAll: () => {
            board.rf.setNodes((nodes) => nodes.map((node) => withSelected(node, true)))
            board.rf.setEdges((edges) => edges.map((edge) => withSelected(edge, edge.selectable !== false)))
        },
        clearSelection: () => {
            ui.set({ isSelectingMore: false })
            board.selectExactly()
        },
        resizeBy: (dw: number, dh: number) => {
            const upsert = selection()
                .free.filter(({ kind }) => kind !== "arrow" && kind !== "screen")
                .map((item) => {
                    const { x, y, w, h } = board.boxOfItem(item)
                    return { ...item, x, y, w: Math.max(snap(w + dw), MIN_SIZE), h: Math.max(snap(h + dh), MIN_SIZE) }
                })
            void board.edit({ upsert, remove: [] })
        },
        setLater: (is_later: boolean) => {
            const drafts = selection().issues.filter(isDraft)
            const steps = drafts.map(({ plan_item_id }) => board.changeStep(plan_item_id, { is_later }))
            void board.edit(NO_CHANGE, { plan: steps })
        },
        addTemplate: (at: Point = board.viewCenter()) =>
            void board
                .add(flowTemplate({ x: at.x - TEMPLATE_WIDTH / 2, y: at.y }, topOf(items())), { select: [] })
                .then(() => board.fit()),
        ask: () => {
            const { items: selected, issues } = selection()
            const names = [...selected.map(nameOf), ...issues.map(({ title }) => title)]
            board.ask()?.(`About ${names.map((name) => `“${name}”`).join(", ")}: `)
        },
    }
}
