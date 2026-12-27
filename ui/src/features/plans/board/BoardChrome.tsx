import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Lightbox } from "@denrei/kit/components/app/lightbox"
import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { MiniMap } from "@xyflow/react"
import { Loader, MonitorSmartphone, Moon, PanelRight, Play, Sun, Workflow } from "lucide-react"
import { memo, use, useCallback, useMemo, useRef } from "react"
import { createPortal } from "react-dom"
import { type CommandContext, commandActions, usePageCommandContext } from "@/commands"
import { BOARD_COMMAND_IDS } from "@/commands/plan-board-commands"
import { DESIGN_VIEW_COMMAND_IDS } from "@/commands/plan-design-commands"
import { ControlButton, UndoButtons, ZoomBar as ZoomButtons } from "../CanvasControls"
import { useEditorState } from "../design/editor/editor-state"
import type { PlanView } from "../plans-data"
import { type BoardView, boardContext } from "./board-context"
import type { BoardItem } from "./board-data"
import { newItem, topOf } from "./board-edits"
import { useBoard, useBoardUi } from "./board-ui"
import { CardPicker } from "./CardPicker"
import { FindBar } from "./find/FindBar"
import type { BoardNode } from "./flow-nodes"
import { CARD_SIZE } from "./geometry"
import { useBoardFile } from "./items/ImageItem"
import { PagePicker } from "./pages/PagePicker"
import { PagesMenu } from "./pages/PagesMenu"
import { ScreenLookContext } from "./ScreenNode"
import { SelectionBar } from "./SelectionBar"
import { ToolRail, type ToolRailProps } from "./ToolRail"

const NOTHING: CommandContext = {}

/** What the commands can do, for a part that shows them. It follows what they depend on. */
export function useBoardCommands(view: BoardView) {
    const board = useBoard()
    useBoardUi((ui) => ui.selectedIds)
    useBoardUi((ui) => ui.tool)
    useBoardUi((ui) => ui.keyZone)
    useBoardUi((ui) => ui.canUndo)
    useBoardUi((ui) => ui.canRedo)
    useBoardUi((ui) => ui.isSelectingMore)
    useBoardUi((ui) => ui.menuPoint)
    useBoardUi((ui) => ui.twinId)
    useBoardUi((ui) => ui.theme)
    useBoardUi((ui) => ui.isPanelOpen)
    useBoardUi((ui) => ui.pageId)
    useBoardUi((ui) => ui.find !== undefined)
    useEditorState(({ selected }) => selected)
    useEditorState(({ copied }) => copied)
    return boardContext(board, view)
}

const minimapClass = ({ type }: BoardNode) =>
    type === "end" ? "opacity-0" : type === "issue" ? "fill-brand!" : "fill-fg-quaternary!"

export type BoardChromeProps = {
    plan: PlanView
    items: readonly BoardItem[]
    view: BoardView
    toolbar: HTMLElement | null
}

/** Everything around the canvas. A change of the board renders it again, a drag does not. */
export function BoardChrome({ plan, items, view, toolbar }: BoardChromeProps) {
    const context = useBoardCommands(view)
    const isPlaying = useBoardUi((ui) => ui.playId !== undefined)
    usePageCommandContext(isPlaying ? NOTHING : context)
    const { planBoard } = context
    // The same function at every edit, so what shows nothing of the edit is not drawn again.
    const latest = useRef(context)
    latest.current = context
    const getContext = useCallback(() => latest.current, [])
    const tools = useSteadyTools(getContext)
    const isPanelOpen = useBoardUi((ui) => ui.isPanelOpen)
    const isUploading = useBoardUi((ui) => ui.isUploading)
    const { pages, page } = useBoard()
    const isFirstPage = page() === pages()[0]
    const openName = pages().length > 1 ? page().name : undefined
    const isEmpty = items.length === 0 && (plan.issues.length === 0 || !isFirstPage)

    return (
        // One wrapper that stays: a bar that comes between others makes the browser style the whole board again.
        <div className="contents">
            {toolbar &&
                createPortal(
                    <BoardControls
                        getContext={getContext}
                        hasScreens={context.planDesign !== undefined}
                        canPlay={planBoard.play !== undefined}
                        openName={openName}
                    />,
                    toolbar,
                )}
            <ToolRail tool={planBoard.tool} {...tools} />
            <FindBar />
            <SelectionBar context={context} items={items} />
            <div className="absolute right-3 bottom-3 z-5">
                <ZoomBar />
            </div>
            {view.hasMinimap && (
                <MiniMap<BoardNode>
                    pannable
                    zoomable
                    ariaLabel="Minimap"
                    maskColor="color-mix(in oklab, var(--panel) 70%, transparent)"
                    nodeClassName={minimapClass}
                    className={cn(
                        "@max-xl/board:hidden bottom-12! overflow-hidden rounded-lg border border-line-secondary bg-popover! shadow-medium",
                        isPanelOpen && "right-68!",
                    )}
                />
            )}
            {isUploading && (
                <span
                    role="status"
                    className="absolute top-3 left-1/2 z-6 flex -translate-x-1/2 items-center gap-1.5 rounded-lg bg-popover px-3 py-1.5 text-fg-secondary text-ui shadow-medium"
                >
                    <Loader aria-hidden className="size-3.5 animate-spin" /> Adding image…
                </span>
            )}
            {isEmpty && planBoard.tool === "select" && (
                <div className="pointer-events-none absolute inset-0 z-3 flex [&_button]:pointer-events-auto">
                    <EmptyState
                        icon={<Workflow />}
                        title="Draw how it works"
                        description="Sketch the flow, draw its screens, and put open questions on sticky notes."
                        action={
                            <div className="flex flex-wrap justify-center gap-2">
                                <Button onClick={planBoard.addTemplate}>Start with a flow</Button>
                                <Button variant="outline" onClick={() => planBoard.pickTool("sticky")}>
                                    Add a sticky note
                                </Button>
                                <Button variant="outline" onClick={planBoard.addScreen}>
                                    Add a screen
                                </Button>
                            </div>
                        }
                    />
                </div>
            )}
            <Pickers plan={plan} />
            <PagePicker />
            <OpenImage />
        </div>
    )
}

type GetContext = () => ReturnType<typeof boardContext>

const useSteadyTools = (getContext: GetContext) =>
    useMemo(
        (): Omit<ToolRailProps, "tool"> => ({
            pickTool: (tool) => getContext().planBoard.pickTool(tool),
            addImage: () => getContext().planBoard.addImage(),
            addCard: () => getContext().planBoard.addCard(),
            addScreen: () => getContext().planBoard.addScreen(),
        }),
        [getContext],
    )

const ZoomBar = memo(function ZoomBar() {
    const { zoomOut, zoomIn, zoomReset, fit } = useBoard()
    return <ZoomButtons onZoomOut={zoomOut} onZoomIn={zoomIn} onReset={zoomReset} onFit={() => fit()} />
})

type ControlsProps = { getContext: GetContext; hasScreens: boolean; canPlay: boolean; openName: string | undefined }

function HistoryButtons() {
    const { undo, redo } = useBoard()
    const canUndo = useBoardUi((ui) => ui.canUndo)
    const canRedo = useBoardUi((ui) => ui.canRedo)
    return <UndoButtons undo={canUndo ? undo : undefined} redo={canRedo ? redo : undefined} />
}

/** The controls in the tab row. The ones for screens are there while the board has a screen. */
const BoardControls = memo(function BoardControls({ getContext, hasScreens, canPlay, openName }: ControlsProps) {
    const { workspace, screens } = useBoard()
    const isDark = use(ScreenLookContext).theme === "dark"
    const isTwin = useBoardUi((ui) => ui.twinId !== undefined)
    const isPanelOpen = useBoardUi((ui) => ui.isPanelOpen)
    return (
        <>
            {/* On the smallest phone Redo is only in the menu. */}
            <span className="contents @max-[22rem]/toolbar:[&>:last-child]:hidden">
                <HistoryButtons />
            </span>
            <PagesMenu getContext={getContext} openName={openName} />
            {hasScreens && (
                <span className="hidden @xl/toolbar:contents">
                    <ControlButton label="Play" onClick={canPlay ? screens.play : undefined}>
                        <Play />
                    </ControlButton>
                    <ControlButton
                        label="Show phone and desktop side by side"
                        isPressed={isTwin}
                        onClick={screens.toggleTwin}
                    >
                        <MonitorSmartphone />
                    </ControlButton>
                    <ControlButton
                        label={isDark ? "Show screens in light" : "Show screens in dark"}
                        onClick={screens.toggleTheme}
                    >
                        {isDark ? <Sun /> : <Moon />}
                    </ControlButton>
                    <ControlButton
                        label={isPanelOpen ? "Hide the panel" : "Show the panel"}
                        isPressed={isPanelOpen}
                        onClick={() => screens.setPanelOpen(!isPanelOpen)}
                    >
                        <PanelRight />
                    </ControlButton>
                </span>
            )}
            <RowMenu
                label="Board actions"
                getActions={() =>
                    commandActions([...BOARD_COMMAND_IDS, ...DESIGN_VIEW_COMMAND_IDS], { workspace, ...getContext() })
                }
            />
        </>
    )
})

const Pickers = memo(function Pickers({ plan }: { plan: PlanView }) {
    const board = useBoard()
    const { ui } = board
    const cardPicker = useBoardUi((state) => state.cardPicker)
    const pickEpic = useBoardUi((state) => state.pickEpic)
    return (
        <>
            <CardPicker
                workspace={board.workspace}
                open={cardPicker !== undefined}
                onOpenChange={(isOpen) => !isOpen && ui.set({ cardPicker: undefined })}
                onPick={(target) => {
                    ui.set({ cardPicker: undefined })
                    const box = board.freeSpotNear(cardPicker?.at ?? board.viewCenter(), CARD_SIZE)
                    void board.add([newItem("card", { target }, box, topOf(board.items()))])
                }}
            />
            <PickerPopover
                trigger={
                    <button
                        type="button"
                        tabIndex={-1}
                        aria-label="Epic for the new issues"
                        className="absolute size-0 overflow-hidden"
                    />
                }
                open={pickEpic !== undefined}
                onOpenChange={(isOpen) => !isOpen && ui.set({ pickEpic: undefined })}
                title="Epic for the new issues"
            >
                <PickerList
                    options={plan.epics.map(({ plan_item_id, title }) => ({ value: plan_item_id, label: title }))}
                    isSelected={() => false}
                    onSelect={(id) => {
                        ui.set({ pickEpic: undefined })
                        pickEpic?.(id)
                    }}
                    placeholder="Add to epic…"
                />
            </PickerPopover>
        </>
    )
})

function OpenImage() {
    const board = useBoard()
    const id = useBoardUi((ui) => ui.openImageId)
    const item = id === undefined ? undefined : board.itemOf(id)
    if (!item) return null
    return <ImageView key={item.plan_item_id} item={item} />
}

function ImageView({ item: { plan_item_id: id, body, file_id } }: { item: BoardItem }) {
    const board = useBoard()
    const file = useBoardFile(board.workspace, file_id)
    return (
        <Lightbox
            images={file ? [{ id, name: body.text ?? "Image", url: file.url }] : []}
            index={file ? 0 : null}
            onIndexChange={() => {}}
            onClose={() => {
                board.ui.set({ openImageId: undefined })
                board.focus(id)
            }}
        />
    )
}
