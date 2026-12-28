import {
    type NodeChange,
    type OnSelectionChangeFunc,
    experimental_useOnNodesChangeMiddleware as useNodesChangeMiddleware,
    useNodesStore,
    useOnSelectionChange,
    useReactFlowStoreApi,
    type Viewport,
} from "@xyflow/react"
import { type FocusEvent, useCallback, useEffect, useMemo, useRef } from "react"
import type { KeyZone } from "@/commands/plan-board-commands"
import { useEditorState } from "../design/editor/editor-state"
import type { PlanSelection } from "../plan-pane"
import { otherEndOf } from "./board-edits"
import { useBoard, useBoardUi } from "./board-ui"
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
import { alignBox, boundsOf, centerOf } from "./geometry"
import { type IssuePlaces, issuePlaces } from "./layout"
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
    const heights = useNodesStore(({ nodes }) =>
        nodes.flatMap(({ type, measured }) => (type === "screen" ? [measured?.height] : [])).join(),
    )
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
        rf.setNodes((old) => mergeNodes(nodes, old, select))
        rf.setEdges((old) => mergeEdges(buildEdges(shown), old, select))
        board.fitDrawn(nodes)

        const { x, y, zoom } = rf.getViewport()
        const left = untouchedView.current
        const isNewPage = shownPage.current !== page_id
        // A page that opened empty shows all that an agent draws, until the person draws or moves the view.
        const isWatching = !isNewPage && !select && left?.x === x && left.y === y && left.zoom === zoom
        untouchedView.current = undefined
        if (!isNewPage && !isWatching) return
        shownPage.current = page_id
        board.showStart(nodes)
        if (isWatching || nodes.length === 0) untouchedView.current = rf.getViewport()
    }, [board, rf, plan, items, mockups, places, showsBlockers, twinId, page_id])

    useEffect(
        () => () => {
            board.saveNudge()
            board.rememberViewport()
        },
        [board],
    )

    return twinId ? [] : places.columns
}

/** Lines up what is dragged, and takes the contents of a frame along. */
export function useDragging() {
    const board = useBoard()
    const { rf, ui } = board

    const arrange = useCallback(
        (changes: NodeChange<BoardNode>[]): NodeChange<BoardNode>[] => {
            const to = new Map(
                changes.flatMap((change) =>
                    change.type === "position" && change.position ? [[change.id, change.position]] : [],
                ),
            )
            const isDragging = changes.some((change) => change.type === "position" && change.dragging)
            const nodes = rf.getNodes()
            const dragged = nodes.filter(({ id }) => to.has(id))
            const cards = dragged.filter(({ type }) => type !== "end")

            if (cards.length === 0) {
                const [end] = dragged
                const at = end && centerOf({ ...boxOfNode(end), ...to.get(end.id) })
                const other_id = end?.type === "end" ? otherEndOf(end.data.item, end.data.end) : undefined
                ui.set({ link: at && isDragging ? { from: at, to: at, overId: board.endAt(at, other_id) } : undefined })
                return changes
            }

            const inDraggedFrame = (node: BoardNode) =>
                node.type !== "issue" && node.data.item.frame_id !== null && to.has(node.data.item.frame_id)
            const members = nodes.filter((node) => !to.has(node.id) && inDraggedFrame(node))
            const moving = new Set([...dragged, ...members])
            const others = nodes.filter((node) => node.type !== "end" && !moving.has(node))
            const area = boundsOf(cards.map((node) => ({ ...boxOfNode(node), ...to.get(node.id) })))
            const { at, guides: near } = alignBox(area, others.map(boxOfNode), GUIDE_REACH_PX / rf.getZoom())
            const shift = { x: at.x - area.x, y: at.y - area.y }
            // A frame does not go into another, and an issue belongs to its epic.
            const canDrop = isDragging && !cards.some(board.isFrame) && cards.some(({ type }) => type !== "issue")
            const dropFrameId = canDrop ? board.frameAt(centerOf({ ...area, ...at }))?.plan_item_id : undefined
            const guides = isDragging ? near : []
            const shown = ui.get()
            if (shown.dropFrameId !== dropFrameId || JSON.stringify(shown.guides) !== JSON.stringify(guides))
                ui.set({ guides, dropFrameId })

            return [
                ...changes.map((change) =>
                    change.type === "position" && change.position
                        ? {
                              ...change,
                              position: { x: change.position.x + shift.x, y: change.position.y + shift.y },
                          }
                        : change,
                ),
                ...members.map((node): NodeChange<BoardNode> => {
                    const frameId = node.type === "issue" ? "" : (node.data.item.frame_id ?? "")
                    const from = rf.getNode(frameId)?.position ?? node.position
                    const goal = to.get(frameId) ?? from
                    const position = {
                        x: node.position.x + goal.x + shift.x - from.x,
                        y: node.position.y + goal.y + shift.y - from.y,
                    }
                    return { id: node.id, type: "position", position, dragging: isDragging }
                }),
            ]
        },
        [board, rf, ui],
    )
    useNodesChangeMiddleware(arrange)

    return useMemo(() => {
        const start = () => ui.set({ isDragging: true })
        const stop = () => {
            ui.set({ isDragging: false, guides: [], dropFrameId: undefined, link: undefined })
            board.saveMoves()
        }
        return {
            onNodeDragStart: start,
            onSelectionDragStart: start,
            onNodeDragStop: stop,
            onSelectionDragStop: stop,
        }
    }, [board, ui])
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
