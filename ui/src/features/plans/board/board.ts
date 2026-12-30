import { toast } from "@denrei/kit/components/ui/toast"
import type { ThemeMode } from "@denrei/kit/theme"
import type { ReactFlowInstance } from "@xyflow/react"
import type { RefObject } from "react"
import type { BoardTool } from "@/commands/plan-board-commands"
import { createStore } from "../create-store"
import type { Mockup } from "../design/design-types"
import type { DesignEditorStore } from "../design/editor/editor-state"
import type { MockupCommands } from "../design/mockups/use-mockup-commands"
import { isRealLink, waitingFor } from "../plan-order"
import type { PlanActions, PlanView } from "../plans-data"
import type { BoardView } from "./board-context"
import {
    type BoardChange,
    type BoardItem,
    type BoardItemKind,
    NO_CHANGE,
    type Point,
    type SaveBoard,
} from "./board-data"
import {
    type ArrowEnd,
    connectedStep,
    heldFrames,
    isDraft,
    isItemTool,
    itemForTool,
    itemsInside,
    newArrow,
    newItem,
    otherEndOf,
    patchItems,
    removeItems,
    topOf,
    withArrowEnd,
} from "./board-edits"
import { createBoardHistory, type PlanStep } from "./board-history"
import { createBoardItems } from "./board-items"
import { mergeItem } from "./board-merge"
import { type BoardMarks, type BoardUi, NO_MARKS } from "./board-ui"
import { createBoardView } from "./board-view"
import { ARROW_END_SIZE, type ArrowEdge, type BoardNode, boxOfNode, itemIdOf, roomOfNode } from "./flow-nodes"
import {
    arrowEnds,
    type Box,
    boxBetween,
    CARD_SIZE,
    centerOf,
    freeSpot,
    isInside,
    readableSize,
    roomOf,
    snap,
} from "./geometry"
import { createPlanSteps } from "./plan-steps"

const NUDGE_SAVE_MS = 400

export type BoardParts = {
    workspace: string
    planId: string
    ui: BoardUi
    rf: ReactFlowInstance<BoardNode, ArrowEdge>
    root: RefObject<HTMLElement | null>
    saveBoard: SaveBoard
    planActions: PlanActions
    /** The parts of the screens: which one is selected, and how they change. */
    editor: DesignEditorStore
    /** The plan as it is now, also for work that began before it changed. */
    latest: RefObject<LatestPlan>
    /** Undo or Redo is about to touch these items. */
    onHistory: (ids: readonly string[], change: BoardChange) => void
}

export type LatestPlan = {
    plan: PlanView
    /** The screens of the plan and the components of its project. */
    mockups: readonly Mockup[]
    onAsk?: (text: string) => void
    view: BoardView
    /** The theme of the app. */
    resolvedTheme: ThemeMode
    commandsFor?: (mockup: Mockup, more?: Partial<MockupCommands>) => MockupCommands
}

type EditOptions = { plan?: readonly PlanStep[]; select?: readonly string[]; editingId?: string }

export type Board = ReturnType<typeof createBoard>

const EDIT_KINDS: readonly BoardItemKind[] = ["sticky", "shape", "text", "arrow", "frame"]

export const withSelected = <Part extends { selected?: boolean }>(part: Part, selected: boolean): Part =>
    (part.selected ?? false) === selected ? part : { ...part, selected }

/** Everything the parts of the board share: what is on it, where it is, and how it changes. */
export function createBoard(parts: BoardParts) {
    const { workspace, planId, ui, rf, root, saveBoard, planActions, editor, latest, onHistory } = parts
    const key = `${workspace}/${planId}`
    const store = createBoardItems(saveBoard, ui, () => latest.current.mockups)
    const history = createBoardHistory(key, store, ui.set, onHistory)
    let selectNext: ReadonlySet<string> | undefined
    let nudgeTimer: number | undefined
    const marks = createStore<BoardMarks>(NO_MARKS)
    /** The nodes that a drag or the arrow keys moved, and whose places are not saved yet. */
    const moving = new Set<string>()

    const view = createBoardView(() => `${key}/${store.page().page_id}`, rf, root, ui)
    const { boxOf } = view
    const { items: allItems, pageItems: items } = store
    const plan = () => latest.current.plan
    const issueOf = (id: string) => plan().issues.find(({ plan_item_id }) => plan_item_id === id)
    const itemOf = (id: string) => allItems().find(({ plan_item_id }) => plan_item_id === id)
    const { addStep, changeStep, removeStep } = createPlanSteps(planId, planActions, plan)
    /** A loose arrow can go to the left or up, so its size can be below zero. */
    const boxOfItem = (item: BoardItem): Box =>
        boxOf(item.plan_item_id) ?? boxBetween(item, { x: item.x + item.w, y: item.y + item.h })
    /** Where an arrow is drawn: from one end to the other. */
    const lineOf = ({ from_id, to_id, x, y, w, h }: BoardItem) => {
        const boxAt = (id: string | null, at: Point): Box => {
            const node = id ? rf.getNode(id) : undefined
            const item = id ? itemOf(id) : undefined
            return node ? roomOfNode(node) : item ? roomOf(item.kind, item) : { ...at, w: 0, h: 0 }
        }
        return arrowEnds(boxAt(from_id, { x, y }), boxAt(to_id, { x: x + w, y: y + h }))
    }
    /** The places that are taken. */
    const boxes = () =>
        rf
            .getNodes()
            .filter((node) => node.type !== "end")
            .map(roomOfNode)

    const isFrame = (node: BoardNode) => node.type === "item" && node.data.item.kind === "frame"

    /** The topmost item or issue under a point. */
    const idAt = (at: Point): string | undefined => {
        const hits = rf
            .getNodes()
            .filter((node) => node.type !== "end" && !isFrame(node) && isInside(at, boxOfNode(node)))
        return hits.sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0))[0]?.id
    }
    /** What an arrow is tied to when it ends there. It never goes back to `other_id`, where it comes from. */
    const endAt = (at: Point, other_id?: string | null) => {
        const id = idAt(at)
        return id === other_id ? undefined : id
    }
    const frameAt = (at: Point) =>
        items()
            .filter((item) => item.kind === "frame" && isInside(at, boxOfItem(item)))
            .sort((a, b) => b.z - a.z)[0]

    const focusNow = (id?: string) => {
        const node = id && root.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
        const target = node || root.current
        target?.focus({ preventScroll: true })
    }
    /** Focus goes to the item once it is on the page, or to the board when there is none. */
    const focus = (id?: string) => void requestAnimationFrame(() => focusNow(id))

    const edit = (change: BoardChange, { plan: steps, select, editingId }: EditOptions = {}) => {
        const before = allItems()
        saveNudge()
        if (select) selectNext = new Set(select)
        if (editingId) ui.set({ editingId })
        return history.edit(store.onOpenPage(before === allItems() ? change : rebased(change, before)), steps)
    }
    /** The change was made from the places before the arrow keys moved the items. */
    const rebased = (change: BoardChange, before: readonly BoardItem[]): BoardChange => {
        const known = new Map(before.map((item) => [item.plan_item_id, item]))
        const upsert = change.upsert.map((item) => {
            const [was, now] = [known.get(item.plan_item_id), itemOf(item.plan_item_id)]
            return was && now ? mergeItem(item, was, now, false).item : item
        })
        return { ...change, upsert }
    }
    const add = (upsert: BoardItem[], options: EditOptions = {}) =>
        edit({ upsert, remove: [] }, { select: upsert.map(({ plan_item_id }) => plan_item_id), ...options })

    /** Selects one item, or adds it while a person selects more than one. */
    const selectOnly = (id: string) => {
        const keeps = ui.get().isSelectingMore
        const isOn = (own: string, wasOn?: boolean) => itemIdOf(own) === itemIdOf(id) || (keeps && wasOn === true)
        rf.setNodes((nodes) => nodes.map((node) => withSelected(node, isOn(node.id, node.selected))))
        rf.setEdges((edges) => edges.map((edge) => withSelected(edge, isOn(edge.id, edge.selected))))
    }

    const selectExactly = (id?: string) => {
        const { selectedIds } = ui.get()
        if (selectedIds.length === (id ? 1 : 0) && selectedIds[0] === id) return
        rf.setNodes((nodes) => nodes.map((node) => withSelected(node, itemIdOf(node.id) === id)))
        rf.setEdges((edges) => edges.map((edge) => withSelected(edge, edge.id === id)))
        ui.set({ selectedIds: id ? [id] : [], panel: undefined })
    }

    const openPage = (page_id: string | undefined) => {
        if (page_id === store.page().page_id) return
        saveNudge()
        view.endTwin()
        view.rememberViewport()
        selectExactly()
        ui.set({ pageId: page_id })
    }

    /** Finds the epic for new issues: the only one, the one a person picks, or a first one named after the plan. */
    const withEpic = (use: (epic_item_id: string, steps: readonly PlanStep[]) => void) => {
        const { epics, title } = plan()
        const [first] = epics
        if (epics.length > 1) return ui.set({ pickEpic: (id) => use(id, []) })
        if (first) return use(first.plan_item_id, [])
        const epic = { kind: "epic", plan_item_id: crypto.randomUUID(), title } as const
        use(epic.plan_item_id, [addStep(epic)])
    }

    const addIssue = (center: Point) =>
        withEpic((epic_item_id, steps) => {
            const spot = { x: snap(center.x - CARD_SIZE.w / 2), y: snap(center.y - CARD_SIZE.h / 2), ...CARD_SIZE }
            const place = newItem("issue", {}, spot, topOf(items()))
            const { plan_item_id } = place
            const step = addStep({ kind: "issue", plan_item_id, epic_item_id, title: "New issue" })
            void add([place], { plan: [...steps, step], editingId: plan_item_id })
        })

    /** What makes one issue wait for another. Nothing, after a toast, when that is not possible. */
    const blockerSteps = (from: string, to: string): PlanStep[] | undefined => {
        const issue = issueOf(to)
        const blocker = issueOf(from)
        if (!issue || !blocker) return undefined
        if (issue.blocked_by.includes(from)) return []
        if (isRealLink(blocker, issue)) {
            toast.add({ title: "Both issues are already created. Change what blocks them on the issue." })
            return undefined
        }
        if (waitingFor(plan().issues, to).has(from)) {
            toast.add({ title: `“${blocker.title}” already waits for “${issue.title}”`, type: "error" })
            return undefined
        }
        return [changeStep(to, { blocked_by: [...issue.blocked_by, from] })]
    }

    const connect = (from: ArrowEnd, to: ArrowEnd) => {
        if ("id" in from && "id" in to) {
            if (from.id === to.id) return
            if (issueOf(from.id) && issueOf(to.id)) {
                const steps = blockerSteps(from.id, to.id)
                if (steps?.length) void edit(NO_CHANGE, { plan: steps })
                return
            }
        }
        void add([newArrow(from, to, topOf(items()))])
    }

    /** An arrow that now ties two issues becomes a blocker and leaves the board. */
    const tiedArrow = (arrow: BoardItem): { change: BoardChange; steps: PlanStep[] } | undefined => {
        const { plan_item_id, from_id, to_id } = arrow
        if (!from_id || !to_id || !issueOf(from_id) || !issueOf(to_id))
            return { change: { upsert: [arrow], remove: [] }, steps: [] }
        const steps = blockerSteps(from_id, to_id)
        return steps && { change: { upsert: [], remove: [plan_item_id] }, steps }
    }

    const placeTool = (tool: BoardTool, box: Box, isDrawn: boolean) => {
        if (tool === "issue") return addIssue(centerOf(box))
        if (!isItemTool(tool)) return
        const kind = tool === "sticky" || tool === "text" || tool === "frame" ? tool : "shape"
        const style = { hue: ui.get().lastHues[kind], size: readableSize(rf.getZoom()) }
        const item = itemForTool(tool, box, topOf(items()), style)
        const { plan_item_id } = item
        if (kind !== "frame") item.frame_id = frameAt(centerOf(box))?.plan_item_id ?? null
        const inside = kind === "frame" && isDrawn ? itemsInside(items(), item, boxOfItem) : []
        void add([item, ...inside.map((member) => ({ ...member, frame_id: plan_item_id }))], {
            select: [plan_item_id],
            editingId: plan_item_id,
        })
    }

    /** Keeps where a drag or the arrow keys left the items. */
    const saveMoves = () => {
        if (moving.size === 0) return
        const moved = new Map<string, BoardItem>()
        const remove: string[] = []
        const steps: PlanStep[] = []
        const nodes = rf.getNodes()
        for (const node of nodes) {
            const { id, position } = node
            if (!moving.has(id)) continue
            if (node.type === "issue") {
                if (node.data.x === position.x && node.data.y === position.y) continue
                const place = itemOf(id) ?? newItem("issue", {}, { ...position, ...CARD_SIZE }, 1)
                moved.set(id, { ...place, plan_item_id: id, ...position })
                continue
            }
            const item = moved.get(itemIdOf(id)) ?? itemOf(itemIdOf(id))
            if (!item) continue
            if (node.type === "end") {
                const middle = ARROW_END_SIZE / 2
                const at = { x: position.x + middle, y: position.y + middle }
                const old = node.data.end === "from" ? item : { x: item.x + item.w, y: item.y + item.h }
                if (at.x === old.x && at.y === old.y) continue
                const isAlone = !nodes.some((other) => other.id !== id && other.selected)
                const over = isAlone ? endAt(at, otherEndOf(item, node.data.end)) : undefined
                const tied = over && tiedArrow(withArrowEnd(item, node.data.end, { id: over }))
                if (tied) {
                    for (const arrow of tied.change.upsert) moved.set(item.plan_item_id, arrow)
                    remove.push(...tied.change.remove)
                    steps.push(...tied.steps)
                } else moved.set(item.plan_item_id, withArrowEnd(item, node.data.end, { at }))
            } else if (item.x !== position.x || item.y !== position.y) {
                const center = centerOf(boxOfNode(node))
                const frame_id = item.kind === "frame" ? null : (frameAt(center)?.plan_item_id ?? null)
                moved.set(id, { ...item, ...position, frame_id })
            }
        }
        moving.clear()
        if (moved.size + remove.length > 0) void history.edit({ upsert: [...moved.values()], remove }, steps)
    }
    const saveNudge = () => {
        if (nudgeTimer === undefined) return
        clearTimeout(nudgeTimer)
        nudgeTimer = undefined
        ui.set({ isNudged: false })
        saveMoves()
    }

    return {
        ...view,
        workspace,
        ui,
        marks,
        moving,
        rf,
        root,
        editor,
        latest,
        items,
        allItems,
        pages: store.pages,
        page: store.page,
        itemsOn: store.itemsOn,
        pageIdOf: store.pageIdOf,
        openPage,
        plan,
        issueOf,
        itemOf,
        boxOfItem,
        lineOf,
        boxes,
        selectExactly,
        endAt,
        focus,
        focusNow,
        edit,
        add,
        addStep,
        changeStep,
        removeStep,
        withEpic,
        connect,
        placeTool,
        saveMoves,
        saveNudge,
        ask: () => latest.current.onAsk,
        attachHistory: history.attach,
        undo: () => {
            saveNudge()
            void history.undo()
        },
        redo: () => {
            saveNudge()
            void history.redo()
        },
        takeSelection: () => {
            const next = selectNext
            selectNext = undefined
            return next
        },
        /** Moves at once and saves when the keys rest, so a held key is one change. */
        nudge: (dx: number, dy: number) => {
            const held = heldFrames(items())
            const ids = new Set(ui.get().selectedIds.filter((id) => !held.has(id)))
            const isMoved = (node: BoardNode) =>
                node.type === "issue"
                    ? ids.has(node.id)
                    : !node.data.item.body.is_locked &&
                      (ids.has(itemIdOf(node.id)) || ids.has(node.data.item.frame_id ?? ""))
            for (const node of rf.getNodes()) if (isMoved(node)) moving.add(node.id)
            if (moving.size === 0) return
            rf.setNodes((nodes) =>
                nodes.map((node) =>
                    isMoved(node) ? { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } } : node,
                ),
            )
            clearTimeout(nudgeTimer)
            nudgeTimer = window.setTimeout(saveNudge, NUDGE_SAVE_MS)
            if (!ui.get().isNudged) ui.set({ isNudged: true })
        },
        resize: (id: string, box: Box) => void edit(patchItems(items(), new Set([id]), () => box)),
        moveArrowEnd: (id: string, end: "from" | "to", target: ArrowEnd) => {
            const arrow = itemOf(id)
            if (!arrow || ("id" in target && target.id === otherEndOf(arrow, end))) return
            const tied = tiedArrow(withArrowEnd(arrow, end, target))
            if (tied) void edit(tied.change, { plan: tied.steps })
        },
        addConnectedStep: (id: string, side: "right" | "bottom", label?: string) => {
            const box = boxOf(id)
            if (!box) return
            const size = itemOf(id)?.body.size ?? readableSize(rf.getZoom())
            const [step, arrow] = connectedStep(items(), { id, box }, side, boxes(), size, label)
            void add([step, arrow], { select: [step.plan_item_id], editingId: step.plan_item_id })
        },
        /** `before` is the text that the person began with. Without a change, what someone else wrote meanwhile stays. */
        commitText: (id: string, typed: string, before: string) => {
            ui.set({ editingId: undefined, isTextChanged: false })
            const text = typed.trim()
            const isChanged = text !== before.trim()
            const issue = issueOf(id)
            if (issue) {
                if (isChanged && text && text !== issue.title)
                    void edit(NO_CHANGE, { plan: [changeStep(id, { title: text })] })
                return
            }
            const item = itemOf(id)
            if (!item) return
            const isEmptyNote =
                !text && (isChanged || !item.body.text) && (item.kind === "sticky" || item.kind === "text")
            if (isEmptyNote) {
                void edit(removeItems(items(), new Set([id])))
                // The note had the focus, and is gone after the next draw.
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => document.activeElement === document.body && focusNow()),
                )
            } else if (isChanged && text !== (item.body.text ?? ""))
                void edit(patchItems(items(), new Set([id]), ({ body }) => ({ body: { ...body, text } })))
        },
        freeSpotNear: (at: Point, { w, h }: { w: number; h: number }) =>
            freeSpot({ x: snap(at.x - w / 2), y: snap(at.y - h / 2), w, h }, boxes()),
        selectOnly,
        revealText: (id: string) => {
            const box = boxOf(id)
            if (box) view.revealReadable(box, itemOf(id)?.body.size)
        },
        canEdit: (id: string) => {
            const issue = issueOf(id)
            const item = itemOf(id)
            return issue ? isDraft(issue) : item !== undefined && !item.body.is_locked && EDIT_KINDS.includes(item.kind)
        },
    }
}
