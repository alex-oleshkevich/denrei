import { toast } from "@denrei/kit/components/ui/toast"
import type { ThemeMode } from "@denrei/kit/theme"
import type { ReactFlowInstance } from "@xyflow/react"
import type { RefObject } from "react"
import type { BoardTool } from "@/commands/plan-board-commands"
import type { Mockup } from "../design/design-types"
import type { DesignEditorStore } from "../design/editor/editor-state"
import type { MockupCommands } from "../design/mockups/use-mockup-commands"
import { waitingFor } from "../plan-order"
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
import type { BoardUi } from "./board-ui"
import { createBoardView } from "./board-view"
import { ARROW_END_SIZE, type ArrowEdge, type BoardNode, boxOfNode, itemIdOf, roomOfNode } from "./flow-nodes"
import { type Box, boxBetween, CARD_SIZE, centerOf, freeSpot, isInside, readableSize, snap } from "./geometry"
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

    const view = createBoardView(
        () => (store.page() === store.pages()[0] ? key : `${key}/${store.page().page_id}`),
        rf,
        root,
        ui,
    )
    const { boxOf } = view
    const { items: allItems, pageItems: items } = store
    const plan = () => latest.current.plan
    const issueOf = (id: string) => plan().issues.find(({ plan_item_id }) => plan_item_id === id)
    const itemOf = (id: string) => allItems().find(({ plan_item_id }) => plan_item_id === id)
    const { addStep, changeStep, removeStep } = createPlanSteps(planId, planActions, issueOf)
    /** A loose arrow can go to the left or up, so its size can be below zero. */
    const boxOfItem = (item: BoardItem): Box =>
        boxOf(item.plan_item_id) ?? boxBetween(item, { x: item.x + item.w, y: item.y + item.h })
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
        saveNudge()
        if (select) selectNext = new Set(select)
        if (editingId) ui.set({ editingId })
        return history.edit(store.onOpenPage(change), steps)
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

    const addBlocker = (from: string, to: string) => {
        const issue = issueOf(to)
        const blocker = issueOf(from)
        if (!issue || !blocker) return
        if (!isDraft(issue)) {
            toast.add({ title: "This issue is already created. Change what blocks it on the issue." })
            return
        }
        if (issue.blocked_by.includes(from)) return
        if (waitingFor(plan().issues, to).has(from)) {
            toast.add({ title: `“${blocker.title}” already waits for “${issue.title}”`, type: "error" })
            return
        }
        void edit(NO_CHANGE, { plan: [changeStep(to, { blocked_by: [...issue.blocked_by, from] })] })
    }

    const connect = (from: ArrowEnd, to: ArrowEnd) => {
        if ("id" in from && "id" in to) {
            if (from.id === to.id) return
            if (issueOf(from.id) && issueOf(to.id)) return addBlocker(from.id, to.id)
        }
        void add([newArrow(from, to, topOf(items()))])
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
        const moved = new Map<string, BoardItem>()
        const nodes = rf.getNodes()
        for (const node of nodes) {
            const { id, position } = node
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
                moved.set(item.plan_item_id, withArrowEnd(item, node.data.end, over ? { id: over } : { at }))
            } else if (item.x !== position.x || item.y !== position.y) {
                const center = centerOf(boxOfNode(node))
                const frame_id = item.kind === "frame" ? null : (frameAt(center)?.plan_item_id ?? null)
                moved.set(id, { ...item, ...position, frame_id })
            }
        }
        if (moved.size > 0) void history.edit({ upsert: [...moved.values()], remove: [] })
    }
    const saveNudge = () => {
        if (nudgeTimer === undefined) return
        clearTimeout(nudgeTimer)
        nudgeTimer = undefined
        saveMoves()
    }

    return {
        ...view,
        workspace,
        ui,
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
        boxes,
        selectExactly,
        isFrame,
        endAt,
        frameAt,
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
        reportHistory: history.report,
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
            const ids = new Set(ui.get().selectedIds)
            const isMoved = (node: BoardNode) =>
                node.type === "issue"
                    ? ids.has(node.id)
                    : !node.data.item.body.is_locked &&
                      (ids.has(itemIdOf(node.id)) || ids.has(node.data.item.frame_id ?? ""))
            rf.setNodes((nodes) =>
                nodes.map((node) =>
                    isMoved(node) ? { ...node, position: { x: node.position.x + dx, y: node.position.y + dy } } : node,
                ),
            )
            clearTimeout(nudgeTimer)
            nudgeTimer = window.setTimeout(saveNudge, NUDGE_SAVE_MS)
        },
        resize: (id: string, box: Box) => void edit(patchItems(items(), new Set([id]), () => box)),
        moveArrowEnd: (id: string, end: "from" | "to", target: ArrowEnd) => {
            const arrow = itemOf(id)
            if (!arrow || ("id" in target && target.id === otherEndOf(arrow, end))) return
            void edit({ upsert: [withArrowEnd(arrow, end, target)], remove: [] })
        },
        addConnectedStep: (id: string, side: "right" | "bottom", label?: string) => {
            const box = boxOf(id)
            if (!box) return
            const size = itemOf(id)?.body.size ?? readableSize(rf.getZoom())
            const [step, arrow] = connectedStep(items(), { id, box }, side, boxes(), size, label)
            void add([step, arrow], { select: [step.plan_item_id], editingId: step.plan_item_id })
        },
        commitText: (id: string, typed: string) => {
            ui.set({ editingId: undefined })
            const text = typed.trim()
            const issue = issueOf(id)
            if (issue) {
                if (text && text !== issue.title) void edit(NO_CHANGE, { plan: [changeStep(id, { title: text })] })
                return
            }
            const item = itemOf(id)
            if (!item) return
            const isEmptyNote = !text && (item.kind === "sticky" || item.kind === "text")
            if (isEmptyNote) {
                void edit(removeItems(items(), new Set([id])))
                // The note had the focus, and is gone after the next draw.
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => document.activeElement === document.body && focusNow()),
                )
            } else if (text !== (item.body.text ?? ""))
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
