import {
    type NodeChange,
    type OnSelectionChangeFunc,
    experimental_useOnNodesChangeMiddleware as useNodesChangeMiddleware,
    useNodesStore,
    useOnSelectionChange,
    useReactFlowStoreApi,
    type Viewport,
} from "@xyflow/react"
import { type FocusEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { KeyZone } from "@/commands/plan-board-commands"
import { useUnsavedGuard } from "@/lib/use-unsaved-guard"
import { useEditorState } from "../design/editor/editor-state"
import type { PlanSelection } from "../plan-pane"
import type { Point } from "./board-data"
import { otherEndOf } from "./board-edits"
import { NO_MARKS, useBoard, useBoardUi } from "./board-ui"
import {
    type ArrowEdge,
    type BoardNode,
    boxOfNode,
    buildEdges,
    buildNodes,
    itemIdOf,
    mergeEdges,
    mergeNodes,
    type ShownBoard,
} from "./flow-nodes"
import { alignBox, type Box, type BoxLines, boundsOf, centerOf, isInside, linesOf } from "./geometry"
import { type IssuePlaces, issuePlaces } from "./layout"
import { ONLY_PAGE } from "./pages/page-items"
import { chatSelection } from "./screen-context"

const GUIDE_REACH_PX = 6
const NO_PLACES: IssuePlaces = { columns: [], places: new Map() }

/** Shows the items and the issues on the canvas. What did not change does not render again. */
export function useShownItems({ plan, items, mockups, showsBlockers }: Omit<ShownBoard, "twinId">) {
    const board = useBoard()
    const { rf } = board
    const shownPage = useRef<string>(undefined)
    const untouchedView = useRef<Viewport>(undefined)
    const { page_id } = board.page()
    const isFirstPage = page_id === board.pages()[0].page_id
    const twinId = useBoardUi((ui) => ui.twinId)
    const [heightsOf] = useState(() => {
        let last = ""
        return (nodes: readonly { type?: string; measured?: { height?: number } }[]) => {
            // The store changes with every step of a drag, and a drag makes no screen taller.
            if (!board.ui.get().isDragging)
                last = nodes.flatMap(({ type, measured }) => (type === "screen" ? [measured?.height] : [])).join()
            return last
        }
    })
    const heights = useNodesStore(({ nodes }) => heightsOf(nodes))
    // biome-ignore lint/correctness/useExhaustiveDependencies: a screen that gets taller moves the issues under it
    const places = useMemo(
        () =>
            isFirstPage
                ? issuePlaces({
                      issues: plan.issues,
                      items,
                      placed: new Set(board.allItems().map(({ plan_item_id }) => plan_item_id)),
                      boxOf: (item) => ({ ...item, h: board.boxOf(item.plan_item_id)?.h ?? item.h }),
                  })
                : NO_PLACES,
        [plan.issues, items, board, heights, isFirstPage],
    )

    // Not a layout effect: the canvas drops what it gets before its own effect has run.
    useEffect(() => {
        const select = board.takeSelection()
        const onPage = new Set([...items.map(({ plan_item_id }) => plan_item_id), ...places.places.keys()])
        const issues = plan.issues.filter(({ plan_item_id }) => onPage.has(plan_item_id))
        const shown = { plan: { ...plan, issues }, items, mockups, showsBlockers, twinId }
        const nodes = buildNodes(shown, places)
        rf.setNodes((old) => mergeNodes(nodes, old, select, board.moving))
        rf.setEdges((old) => mergeEdges(buildEdges(shown), old, select))
        board.fitDrawn(nodes)

        const { x, y, zoom } = rf.getViewport()
        const left = untouchedView.current
        // The only page has no row, and gets one with the second page.
        const isNamedNow = shownPage.current === ONLY_PAGE && isFirstPage
        const isNewPage = shownPage.current !== page_id && !isNamedNow
        // A page that opened empty shows all that an agent draws, until the person draws or moves the view.
        const isWatching = !isNewPage && !select && left?.x === x && left.y === y && left.zoom === zoom
        untouchedView.current = undefined
        shownPage.current = page_id
        if (!isNewPage && !isWatching) return
        if (isWatching && nodes.length > 0) board.showAll(nodes)
        else board.showStart(nodes)
        if (isWatching || nodes.length === 0) untouchedView.current = rf.getViewport()
    }, [board, rf, plan, items, mockups, places, showsBlockers, twinId, page_id, isFirstPage])

    useEffect(
        () => () => {
            board.saveNudge()
            board.rememberViewport()
        },
        [board],
    )

    return twinId ? [] : places.columns
}

/** What stays the same while one drag goes on, so each step only looks at what moves. */
type DragScene = {
    /** What a person drags, without the loose ends of arrows. */
    cards: readonly { id: string; box: Box }[]
    /** What is in the dragged frames, with its place at the start. */
    members: readonly { id: string; at: Point; frame: { id: string; at: Point } }[]
    /** The edges and centers of all that stays. */
    lines: readonly BoxLines[]
    /** Where the cards can be dropped, the topmost first. */
    frames: readonly { id: string; box: Box }[]
}

function dragScene(nodes: readonly BoardNode[], draggedIds: ReadonlySet<string>): DragScene {
    const known = new Map(nodes.map((node) => [node.id, node]))
    const dragged = nodes.filter(({ id, type }) => draggedIds.has(id) && type !== "end")
    const members = nodes.flatMap((node) => {
        const frame = node.type === "issue" ? undefined : known.get(node.data.item.frame_id ?? "")
        if (!frame || draggedIds.has(node.id) || !draggedIds.has(frame.id)) return []
        return [{ id: node.id, at: node.position, frame: { id: frame.id, at: frame.position } }]
    })
    const moving = new Set([...draggedIds, ...members.map(({ id }) => id)])
    const others = nodes.filter(({ id, type }) => type !== "end" && !moving.has(id))
    const isFrame = (node: BoardNode) => node.type === "item" && node.data.item.kind === "frame"
    // A frame does not go into another, and an issue belongs to its epic.
    const canDrop = !dragged.some(isFrame) && dragged.some(({ type }) => type !== "issue")
    return {
        cards: dragged.map((node) => ({ id: node.id, box: boxOfNode(node) })),
        members,
        lines: others.map((node) => linesOf(boxOfNode(node))),
        frames: canDrop
            ? others
                  .filter(isFrame)
                  .sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0))
                  .map((node) => ({ id: node.id, box: boxOfNode(node) }))
            : [],
    }
}

/** Lines up what is dragged, and takes the contents of a frame along. */
export function useDragging() {
    const board = useBoard()

    const [arrange] = useState(() => {
        const { rf, ui, marks, moving } = board
        let scene: DragScene | undefined

        const stop = () => {
            if (scene) return
            ui.set({ isDragging: false })
            board.saveMoves()
        }

        /** An end of an arrow goes to what is under it. */
        const showLink = (id: string, position: Point, isDragging: boolean) => {
            const end = rf.getNode(id)
            if (end?.type !== "end") return
            const at = centerOf({ ...boxOfNode(end), ...position })
            const overId = board.endAt(at, otherEndOf(end.data.item, end.data.end))
            marks.set({ link: isDragging ? { from: at, to: at, overId } : undefined })
        }

        return (changes: NodeChange<BoardNode>[]): NodeChange<BoardNode>[] => {
            const moves = changes.flatMap((change) =>
                change.type === "position" && change.position && change.dragging !== undefined
                    ? [{ id: change.id, position: change.position, isDragging: change.dragging }]
                    : [],
            )
            const [first] = moves
            // A handle that resizes an item moves it too, but that is no drag.
            if (!first) return changes

            const { isDragging } = first
            if (!scene) {
                scene = dragScene(rf.getNodes(), new Set(moves.map(({ id }) => id)))
                ui.set({ isDragging: true })
            }
            const { cards, members, lines, frames } = scene
            for (const { id } of [...moves, ...members]) moving.add(id)
            if (!isDragging) {
                scene = undefined
                // After these changes. A drag that is cancelled ends here too, and no other callback hears of it.
                queueMicrotask(stop)
            }
            if (cards.length === 0) {
                showLink(first.id, first.position, isDragging)
                return changes
            }

            const to = new Map(moves.map(({ id, position }) => [id, position]))
            const area = boundsOf(cards.map(({ id, box }) => ({ ...box, ...to.get(id) })))
            const { at, guides } = alignBox(area, lines, GUIDE_REACH_PX / rf.getZoom())
            const shift = { x: at.x - area.x, y: at.y - area.y }
            const center = centerOf({ ...area, ...at })
            const dropFrameId = frames.find(({ box }) => isInside(center, box))?.id
            const shown = marks.get()
            if (!isDragging) marks.set(NO_MARKS)
            else if (guides.length + shown.guides.length > 0 || dropFrameId !== shown.dropFrameId)
                marks.set({ guides, dropFrameId })

            return [
                ...changes.map((change) =>
                    change.type === "position" && change.position
                        ? {
                              ...change,
                              position: { x: change.position.x + shift.x, y: change.position.y + shift.y },
                          }
                        : change,
                ),
                ...members.map(({ id, at: start, frame }): NodeChange<BoardNode> => {
                    const goal = to.get(frame.id) ?? frame.at
                    const position = {
                        x: start.x + goal.x + shift.x - frame.at.x,
                        y: start.y + goal.y + shift.y - frame.at.y,
                    }
                    return { id, type: "position", position, dragging: isDragging }
                }),
            ]
        }
    })
    useNodesChangeMiddleware(arrange)
}

/** Saves what is still open when a person leaves the page, and warns while something is not saved. */
export function UnsavedWork() {
    const board = useBoard()
    useUnsavedGuard(useBoardUi((ui) => ui.isSaving || ui.isNudged || ui.isTextChanged))

    useEffect(() => {
        const flush = () => {
            const field = document.activeElement
            if (field instanceof HTMLTextAreaElement && board.root.current?.contains(field)) field.blur()
            board.saveNudge()
        }
        const onHide = () => document.visibilityState === "hidden" && flush()
        document.addEventListener("visibilitychange", onHide)
        window.addEventListener("pagehide", flush)
        return () => {
            document.removeEventListener("visibilitychange", onHide)
            window.removeEventListener("pagehide", flush)
        }
    }, [board])
    return null
}

export type SelectionReportProps = { onSelect: (selection: readonly PlanSelection[]) => void }

/** Tells the commands, the screens and the chat what is selected. It draws nothing, so the canvas is not drawn again. */
export function SelectionReport({ onSelect }: SelectionReportProps) {
    const board = useBoard()
    const { ui, editor } = board
    const { optionsStore } = useReactFlowStoreApi<BoardNode, ArrowEdge>()
    const isSelectingMore = useBoardUi((state) => state.isSelectingMore)
    const selectedIds = useBoardUi((state) => state.selectedIds)
    const selectedPart = useEditorState(({ selected }) => selected)

    const onChange = useCallback<OnSelectionChangeFunc<BoardNode, ArrowEdge>>(
        ({ nodes, edges }) => {
            const ids = [...new Set([...nodes, ...edges].map(({ id }) => itemIdOf(id)))]
            ui.set({ selectedIds: ids, panel: undefined })
            const [item] = ids.length === 1 ? ids.map(board.itemOf) : []
            editor.follow(item?.mockup_id ?? undefined)
        },
        [board, ui, editor],
    )
    useOnSelectionChange({ onChange })

    // biome-ignore lint/correctness/useExhaustiveDependencies: both are parts of what is selected
    useEffect(() => onSelect(chatSelection(board)), [board, onSelect, selectedIds, selectedPart])

    useEffect(() => optionsStore.setState({ multiSelectionActive: isSelectingMore }), [optionsStore, isSelectingMore])
    return null
}

/** What Tab reaches is selected, so the keys act on it. */
export function useFocusSelection() {
    const { ui, rf, selectOnly, reveal, revealBox } = useBoard()
    return useCallback(
        ({ target }: FocusEvent) => {
            // A comment that opens outside of the view would scroll the page to its form.
            if (target.matches("[data-comment]:focus-visible"))
                requestAnimationFrame(() => {
                    const { x, y, width, height } = target.getBoundingClientRect()
                    const zoom = rf.getZoom()
                    const at = rf.screenToFlowPosition({ x, y }, { snapToGrid: false })
                    revealBox({ ...at, w: width / zoom, h: height / zoom })
                })
            const id = target.matches(".react-flow__node:focus-visible, .react-flow__edge:focus-visible")
                ? target.getAttribute("data-id")
                : null
            if (!id || ui.get().selectedIds.includes(itemIdOf(id))) return
            selectOnly(id)
            reveal(id)
        },
        [ui, rf, selectOnly, reveal, revealBox],
    )
}

/** Knows whether a key is meant for the board, for the page around it, or for a text. */
export function useKeyZone() {
    const { ui, root } = useBoard()
    useEffect(() => {
        const look = (target: EventTarget | null) => {
            // A menu acts on what had the focus before it opened, and no key gets past it.
            if (!(target instanceof Element)) return
            const overlay = target.closest('[role="menu"], [role="dialog"]')
            // A chat or a comment lies over the board and lets keys through, but none of them is for the board.
            const isPassing = overlay?.querySelector("[data-keys-pass]")
            if (overlay && !isPassing) return
            const isTyping =
                isPassing || target.closest('input, textarea, select, [contenteditable="true"], [data-keys-pass]')
            const own = target.closest<HTMLElement>("[data-keys]")?.dataset.keys as KeyZone | undefined
            const keyZone = isTyping ? "typing" : (own ?? (root.current?.contains(target) ? "board" : "page"))
            if (ui.get().keyZone !== keyZone) ui.set({ keyZone })
        }
        const onEvent = (event: Event) => look(event.target)
        look(document.activeElement)
        document.addEventListener("focusin", onEvent)
        document.addEventListener("pointerdown", onEvent)
        return () => {
            document.removeEventListener("focusin", onEvent)
            document.removeEventListener("pointerdown", onEvent)
        }
    }, [ui, root])
}
