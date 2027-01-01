import "@xyflow/react/dist/style.css"
import { toast } from "@denrei/kit/components/ui/toast"
import { useTheme } from "@denrei/kit/theme"
import { useNavigate } from "@tanstack/react-router"
import { Background, ConnectionMode, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow } from "@xyflow/react"
import {
    type ComponentProps,
    type MouseEvent,
    memo,
    type TouchEvent,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react"
import { commandActions, isOverlayOpen } from "@/commands"
import { BOARD_ADD_COMMAND_IDS, BOARD_ITEM_COMMAND_IDS } from "@/commands/plan-board-commands"
import { DESIGN_PART_COMMAND_IDS } from "@/commands/plan-design-commands"
import { withContextMenu } from "@/hoc/withContextMenu"
import { useFileTransfer } from "@/lib/uploads"
import type { Mockup } from "../design/design-types"
import { DragLabel } from "../design/editor/DragParts"
import { createDesignEditor, EditorContext } from "../design/editor/editor-state"
import { useSameItems } from "../design/editor/use-same-items"
import { useMockupActions } from "../design/mockups/mockups-data"
import { useLongPress } from "../design/mockups/use-long-press"
import { useMockupCommands } from "../design/mockups/use-mockup-commands"
import type { PlanPaneProps } from "../plan-pane"
import { type PlanView, usePlanActions } from "../plans-data"
import { edgeTypes } from "./ArrowLine"
import { BoardChrome, useBoardCommands } from "./BoardChrome"
import { BoardDialogs } from "./BoardDialogs"
import { nodeTypes } from "./BoardNodes"
import { BoardPanels } from "./BoardPanels"
import { createBoard, type LatestPlan } from "./board"
import { createBoardActions } from "./board-actions"
import type { BoardView, FullBoard } from "./board-context"
import { type BoardItem, NO_CHANGE, useSaveBoard } from "./board-data"
import { createBoardImages, imageFiles } from "./board-images"
import { createBoardScreens } from "./board-screens"
import { BoardProvider, createBoardUi, useBoard } from "./board-ui"
import { MIN_ZOOM } from "./board-view"
import { AddStepButtons, ColumnHeads, DragMarks } from "./CanvasMarks"
import { createBoardFind } from "./find/board-find"
import { type ArrowEdge, type BoardNode, itemIdOf } from "./flow-nodes"
import { GRID } from "./geometry"
import { cancelTouch, panByTouch } from "./gestures"
import { createBoardPages } from "./pages/board-pages"
import { BoardPlay } from "./play/BoardPlay"
import { ScreenLookContext } from "./ScreenNode"
import { hasPartSelected } from "./screen-context"
import { ToolLayer } from "./ToolLayer"
import { SelectionReport, UnsavedWork, useDragging, useFocusSelection, useKeyZone, useShownItems } from "./use-canvas"

const NO_NODES: BoardNode[] = []
const NO_EDGES: ArrowEdge[] = []
const MAX_ZOOM = 2
const DRAG_THRESHOLD_PX = 3
const DOT_GAP = GRID * 1.5
const MIDDLE_BUTTON = [1]
const MULTI_SELECT_KEYS = ["Shift", "Meta", "Control"]
const PRO_OPTIONS = { hideAttribution: true }

export type BoardCanvasProps = Pick<
    PlanPaneProps,
    | "workspace"
    | "plan"
    | "toolbar"
    | "onSelect"
    | "onAsk"
    | "onChange"
    | "page"
    | "onPageChange"
    | "reveal"
    | "onRevealed"
> & {
    /** The screens of the plan and the components of its project. */
    mockups: readonly Mockup[]
    view: BoardView
}

export function BoardCanvas(props: BoardCanvasProps) {
    return (
        <ReactFlowProvider>
            <Surface {...props} />
        </ReactFlowProvider>
    )
}

function Surface(props: BoardCanvasProps) {
    const { workspace, plan, mockups, view, toolbar, onSelect } = props
    const { board, dialogs } = useNewBoard(props)
    const { ui, editor } = board
    const items = useSyncExternalStore(ui.subscribe, board.items)
    const chosenTheme = useSyncExternalStore(ui.subscribe, () => ui.get().theme)
    const theme = chosenTheme ?? board.latest.current.resolvedTheme
    const components = useSameItems(mockups.filter(({ kind }) => kind === "component"))
    const look = useMemo(() => ({ theme, components }), [theme, components])

    // biome-ignore lint/correctness/useExhaustiveDependencies: a screen, a part or a component can be gone from them
    useEffect(() => board.screens.leaveGone(), [mockups, board])

    useEffect(() => {
        const { twinId } = ui.get()
        const isThere = (rows: readonly { mockup_id: string | null }[]) => rows.some((row) => row.mockup_id === twinId)
        if (twinId && !(isThere(items) && isThere(mockups))) board.endTwin()
    }, [items, mockups, ui, board])

    return (
        <BoardProvider value={board}>
            <EditorContext value={editor}>
                <ScreenLookContext value={look}>
                    <div className="@container/board relative flex min-h-0 min-w-0 flex-1 flex-col">
                        <SurfaceWithMenu ref={board.root} view={view}>
                            <Canvas
                                plan={plan}
                                items={items}
                                mockups={mockups}
                                hasBlockers={view.hasBlockers}
                                onSelect={onSelect}
                            />
                            <BoardChrome plan={plan} items={items} view={view} toolbar={toolbar} />
                        </SurfaceWithMenu>
                        <BoardPanels items={items} mockups={mockups} />
                    </div>
                    <DragLabel />
                    <BoardDialogs workspace={workspace} plan={plan} />
                    <BoardPlay />
                    {dialogs}
                </ScreenLookContext>
            </EditorContext>
        </BoardProvider>
    )
}

function useNewBoard({
    workspace,
    plan,
    mockups,
    view,
    page,
    onPageChange,
    reveal,
    onRevealed,
    onAsk,
}: BoardCanvasProps) {
    const planId = plan.plan_id
    const rf = useReactFlow<BoardNode, ArrowEdge>()
    const root = useRef<HTMLElement>(null)
    const saveBoard = useSaveBoard(workspace, planId)
    const planActions = usePlanActions(workspace)
    const mockupActions = useMockupActions(workspace)
    const { upload } = useFileTransfer(workspace)
    const navigate = useNavigate()
    const { resolvedTheme } = useTheme()
    // The menu that asks takes the focus once more while it closes, so the chat gets it after that.
    const ask = onAsk && ((text: string) => void requestAnimationFrame(() => onAsk(text)))
    const now = { plan, mockups, view, resolvedTheme, onAsk: ask }
    const latest = useRef<LatestPlan>(now)

    const [board] = useState((): FullBoard => {
        const ui = createBoardUi(page)
        const editor = createDesignEditor({
            mockups: () => mockupActions.shownIn(planId),
            actions: mockupActions,
            root,
            selectScreen: (mockup_id) => core.selectExactly(screens.itemOfMockup(mockup_id)?.plan_item_id),
            focus: () => core.focusNow(ui.get().selectedIds[0]),
            doStep: (mockup_id, step) => {
                const id = screens.itemOfMockup(mockup_id)?.plan_item_id ?? mockup_id
                return core.edit(NO_CHANGE, { plan: [{ id, ...step }] })
            },
        })
        const core = createBoard({
            workspace,
            planId,
            ui,
            rf,
            root,
            saveBoard,
            planActions,
            editor,
            latest,
            onHistory: (ids, change) => screens.bringBack(ids, change),
        })
        const screens = createBoardScreens(core, mockupActions)
        return Object.assign(core, {
            actions: createBoardActions(core, screens),
            images: createBoardImages(core, upload),
            screens,
            find: createBoardFind(core, screens),
            boardPages: createBoardPages(core),
            commentActions: mockupActions,
            navigate,
        })
    })
    const { editor, screens } = board
    const { commandsFor, dialogs } = useMockupCommands(workspace, {
        approval: { issues: plan.issues },
        rename: async (mockup_id, name) => {
            const mockup = editor.mockupOf(mockup_id)
            return mockup && editor.rename(mockup, name)
        },
        onCreated: screens.place,
        onVariantChosen: screens.showMockup,
    })
    // Not in an effect: the toolbar and the menus read it while they are drawn.
    latest.current = { ...now, commandsFor }

    useEffect(() => board.attachHistory(), [board])

    // The address says nothing for the first page.
    const openPage = useSyncExternalStore(board.ui.subscribe, () => {
        const { page_id } = board.page()
        return page_id === board.pages()[0].page_id ? undefined : page_id
    })
    useEffect(() => {
        if (openPage !== page) onPageChange?.(openPage)
    }, [openPage, page, onPageChange])

    useEffect(() => {
        const first = reveal?.[0]
        if (!first) return
        onRevealed?.()
        const show = () => {
            board.endTwin()
            screens.goTo(first, () => board.fit(reveal))
        }
        // A board that has just opened draws its items after this.
        requestAnimationFrame(() => requestAnimationFrame(show))
    }, [reveal, onRevealed, board, screens])
    return { board, dialogs }
}

type BoardSurfaceProps = ComponentProps<"section"> & { view: BoardView }

/** Takes what the browser hands over: right clicks, dropped images and pasted text. */
function BoardSurface({ view: _, children, ...props }: BoardSurfaceProps) {
    const board = useBoard()
    const { ui, rf } = board
    const selectFocused = useFocusSelection()
    useKeyZone()
    usePaste()

    const placeOf = ({ clientX, clientY }: { clientX: number; clientY: number }) =>
        rf.screenToFlowPosition({ x: clientX, y: clientY }, { snapToGrid: false })
    const rememberPress = (target: EventTarget, spot: { clientX: number; clientY: number }) => {
        const pressed = target instanceof Element ? target.closest(".react-flow__node, .react-flow__edge") : null
        ui.set({ press: { id: pressed?.getAttribute("data-id") ?? undefined, at: placeOf(spot) } })
    }
    const openMenu = (target: Element, clientX: number, clientY: number) =>
        target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }))

    // React Flow keeps the touches for itself, so the menu does not see a long press or a pinch.
    const finger = useRef<Touch>(undefined)
    useLongPress(board.root, (x, y) => {
        const target = document.elementFromPoint(x, y)
        if (!target || ui.get().tool !== "select") return
        if (finger.current) cancelTouch(finger.current)
        openMenu(target, x, y)
    })
    const onTouchStartCapture = (event: TouchEvent) => {
        const [first, second] = event.nativeEvent.touches
        // Not the touch that `panByTouch` makes.
        if (!event.isTrusted || !first) return
        finger.current = first
        if (!second) rememberPress(event.target, first)
        else if (ui.get().tool === "select") {
            cancelTouch(first)
            panByTouch(board.root.current?.querySelector(".react-flow__renderer"), event)
        }
    }

    return (
        <section
            aria-label="Board"
            tabIndex={-1}
            {...props}
            onFocus={selectFocused}
            onContextMenuCapture={(event) => rememberPress(event.target, event)}
            onTouchStartCapture={onTouchStartCapture}
            onDoubleClick={({ target, clientX, clientY }) => {
                const isEmptySpot = target instanceof Element && target.matches(".react-flow__pane")
                if (isEmptySpot && ui.get().tool === "select") openMenu(target, clientX, clientY)
            }}
            onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
            onDrop={(event) => {
                const files = imageFiles(event.dataTransfer)
                if (!event.dataTransfer.types.includes("Files")) return
                event.preventDefault()
                event.currentTarget.focus()
                if (files.length > 0) void board.images.add(files, placeOf(event))
                else toast.add({ title: "Only images can go on the board." })
            }}
            className="relative min-h-0 flex-1 overflow-hidden outline-none"
        >
            {children}
        </section>
    )
}

function usePaste() {
    const board = useBoard()
    useEffect(() => {
        const { ui, actions, images } = board
        const onPaste = (event: ClipboardEvent) => {
            if (!board.root.current?.getClientRects().length) return
            if (ui.get().keyZone === "typing" || ui.get().playId || isOverlayOpen() || hasPartSelected(board)) return
            const files = imageFiles(event.clipboardData)
            event.preventDefault()
            if (files.length > 0) void images.add(files)
            else actions.paste(event.clipboardData?.getData("text/plain") ?? "")
        }
        document.addEventListener("paste", onPaste)
        return () => document.removeEventListener("paste", onPaste)
    }, [board])
}

/** The menu is about what was pressed: an item, the selection it is part of, or an empty place. */
function useMenuActions({ view }: BoardSurfaceProps) {
    const { ui, actions, selectOnly, workspace } = useBoard()
    const context = useBoardCommands(view)

    useLayoutEffect(() => {
        const { press, selectedIds } = ui.get()
        ui.set({ tool: "select", menuPoint: press?.id ? undefined : press?.at })
        if (!press?.id) actions.clearSelection()
        else if (!selectedIds.includes(itemIdOf(press.id))) selectOnly(press.id)
        return () => ui.set({ menuPoint: undefined })
    }, [ui, actions, selectOnly])

    const ids = context.planDesign?.part
        ? DESIGN_PART_COMMAND_IDS
        : context.planBoard?.selection
          ? BOARD_ITEM_COMMAND_IDS
          : BOARD_ADD_COMMAND_IDS
    return commandActions(ids, { workspace, ...context })
}

const SurfaceWithMenu = withContextMenu(BoardSurface, useMenuActions)

type CanvasProps = Pick<BoardCanvasProps, "mockups" | "onSelect"> & {
    plan: PlanView
    items: readonly BoardItem[]
    hasBlockers: boolean
}

const Canvas = memo(function Canvas({ plan, items, mockups, onSelect, hasBlockers }: CanvasProps) {
    const board = useBoard()
    const columns = useShownItems({ plan, items, mockups, showsBlockers: hasBlockers })
    useDragging()

    // Every node and edge gets it, so another function would draw them all again.
    const open = useCallback(
        (_event: MouseEvent, { id }: { id: string }) => {
            const item = board.itemOf(id)
            const mockup = item && board.screens.mockupOf(item.mockup_id)
            if (mockup) board.latest.current.commandsFor?.(mockup).rename()
            else if (item?.kind === "image") board.ui.set({ openImageId: id })
            else if (board.canEdit(id)) board.ui.set({ editingId: id })
        },
        [board],
    )

    return (
        <ReactFlow<BoardNode, ArrowEdge>
            defaultNodes={NO_NODES}
            defaultEdges={NO_EDGES}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodeDoubleClick={open}
            onEdgeDoubleClick={open}
            nodesConnectable={false}
            nodeDragThreshold={DRAG_THRESHOLD_PX}
            elevateNodesOnSelect={false}
            elevateEdgesOnSelect={false}
            selectionOnDrag
            selectionMode={SelectionMode.Partial}
            selectionKeyCode={null}
            multiSelectionKeyCode={MULTI_SELECT_KEYS}
            panOnDrag={MIDDLE_BUTTON}
            panOnScroll
            zoomOnDoubleClick={false}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            connectionMode={ConnectionMode.Loose}
            deleteKeyCode={null}
            disableKeyboardA11y
            proOptions={PRO_OPTIONS}
            // Its own layer: Chrome leaves texts cut in half when zen mode moves the board.
            className="touch-none bg-panel! will-change-transform"
        >
            <Background gap={DOT_GAP} color="var(--line-primary)" bgColor="transparent" />
            <ColumnHeads columns={columns} />
            <DragMarks />
            <AddStepButtons />
            <ToolLayer />
            <SelectionReport onSelect={onSelect} />
            <UnsavedWork />
        </ReactFlow>
    )
})
