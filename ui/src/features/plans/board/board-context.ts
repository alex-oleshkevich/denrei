import type { UseNavigateResult } from "@tanstack/react-router"
import type { CommandContext } from "@/commands"
import type { BoardSelectionContext } from "@/commands/plan-board-commands"
import type { MockupActions } from "../design/mockups/mockups-data"
import type { Board } from "./board"
import type { BoardActions } from "./board-actions"
import type { BoardItem, BoardItemKind } from "./board-data"
import { heldFrames, isDraft, isItemTool, isPlaceTool, sizeOfTool } from "./board-edits"
import type { BoardImages } from "./board-images"
import type { BoardScreens } from "./board-screens"
import type { BoardPanel } from "./board-ui"
import type { BoardFind } from "./find/board-find"
import { CARD_SIZE, readableSize } from "./geometry"
import type { BoardPages } from "./pages/board-pages"
import { hasPartSelected, screenContext } from "./screen-context"

const ANSWERS = ["Yes", "No"]

/** What a person can show and hide. */
export type BoardView = {
    hasMinimap: boolean
    toggleMinimap: () => void
    hasBlockers: boolean
    toggleBlockers: () => void
    /** The panel opens by itself with the first part that is selected. */
    isPanelWanted: boolean
    togglePanelWanted: () => void
}

export type FullBoard = Board & {
    actions: BoardActions
    images: BoardImages
    screens: BoardScreens
    find: BoardFind
    boardPages: BoardPages
    commentActions: Pick<MockupActions, "addComment" | "changeComment" | "removeComment">
    navigate: UseNavigateResult<string>
}

const TEXT_KINDS: readonly BoardItemKind[] = ["sticky", "shape", "text"]
const COLOR_KINDS: readonly BoardItemKind[] = [...TEXT_KINDS, "arrow", "ink", "frame"]
const NOTE_KINDS: readonly BoardItemKind[] = ["sticky", "shape"]
const STEP_KINDS: readonly BoardItemKind[] = [...NOTE_KINDS, "screen"]

function selectionContext(board: FullBoard): BoardSelectionContext | undefined {
    const { ui, workspace, actions, images, navigate, screens } = board
    const { ids, items, free, issues, blockers } = actions.selection()
    if (ids.length === 0 || hasPartSelected(board)) return undefined

    const [item] = ids.length === 1 ? items : []
    const [issue] = ids.length === 1 ? issues : []
    const freeItem = item && !item.body.is_locked ? item : undefined
    const drafts = issues.filter(isDraft)
    // Moving a frame would move what is locked in it.
    const held = heldFrames(board.items())
    const movable = free.filter(({ plan_item_id }) => !held.has(plan_item_id))
    const boxes = free.filter(({ kind }) => kind !== "arrow")
    const isComponent = ({ mockup_id }: BoardItem) => screens.mockupOf(mockup_id)?.kind === "component"
    // An open component has its own Duplicate, Close and Delete.
    const isOnlyComponent = item !== undefined && isComponent(item)
    const ends = items.filter(({ kind }) => kind !== "arrow" && kind !== "frame")
    const isEach = (kinds: readonly BoardItemKind[]) =>
        free.length > 0 && free.length === ids.length && free.every(({ kind }) => kinds.includes(kind))
    const [onlyId] = ids.length === 1 ? ids : []
    const canCopy = actions.canCopy()
    const isConvertible = free.some(({ kind, body }) => NOTE_KINDS.includes(kind) && body.text)
    const open = (panel: BoardPanel) => () => ui.set({ panel })

    const target = item?.body.target
    const openTarget = () => {
        const key = issue?.issue?.key ?? target?.key
        if (!key) return
        const params = { workspace, key }
        if (issue || target?.kind === "issue") return void navigate({ to: "/$workspace/issue/$key", params })
        const id = target?.target_id ?? ""
        if (target?.kind === "epic")
            void navigate({ to: "/$workspace/projects/$key/epics/$epic_id", params: { ...params, epic_id: id } })
        else
            void navigate({
                to: "/$workspace/projects/$key/releases/$release_id",
                params: { ...params, release_id: id },
            })
    }

    const addAnswer = (id: string) => () => {
        const given = board.items().filter(({ from_id }) => from_id === id).length
        board.addConnectedStep(id, given === 0 ? "right" : "bottom", ANSWERS[given] ?? "Other")
    }

    return {
        ...(onlyId && board.canEdit(onlyId) && { edit: () => ui.set({ editingId: onlyId }) }),
        ...(item?.kind === "image" && { view: () => ui.set({ openImageId: item.plan_item_id }) }),
        ...((issue?.issue || target) && { open: openTarget }),
        ...(board.ask() && blockers.length < ids.length && { ask: actions.ask }),
        ...(isConvertible && { convert: actions.convert }),
        ...(ids.length === 2 && ends.length + issues.length === 2 && { connect: actions.connect }),
        ...(freeItem &&
            STEP_KINDS.includes(freeItem.kind) && {
                addStep: (side) => board.addConnectedStep(freeItem.plan_item_id, side),
            }),
        ...(freeItem?.body.shape === "decision" && { addAnswer: addAnswer(freeItem.plan_item_id) }),
        ...(isEach(COLOR_KINDS) && { changeColor: open("color") }),
        ...(isEach(TEXT_KINDS) && { changeText: open("text") }),
        ...(isEach(["shape"]) && { changeShape: open("shape") }),
        ...(isEach(["arrow"]) && { changeArrow: open("arrow") }),
        ...(freeItem?.kind === "image" && {
            replaceImage: () => images.replace(freeItem.plan_item_id),
            resetSize: () => images.resetSize(freeItem.plan_item_id),
        }),
        ...(drafts.length > 0 && {
            isLater: drafts.every(({ is_later }) => is_later),
            setLater: actions.setLater,
        }),
        ...((issues.length > 0 || movable.some(({ from_id, to_id }) => !from_id && !to_id)) && {
            moveToPage: () => ui.set({ pagePicker: "move" }),
        }),
        ...(items.length > 0 && {
            isLocked: free.length === 0,
            toggleLock: actions.toggleLock,
            reorder: actions.reorder,
        }),
        ...(canCopy && { copy: actions.copy, duplicate: () => void actions.duplicate() }),
        ...(actions.canCut() && { cut: actions.cut }),
        ...(boxes.some(({ kind }) => kind !== "screen") && { resize: actions.resizeBy }),
        ...(boxes.some(({ kind }) => kind !== "frame") && { frame: actions.frame }),
        ...(free.length + drafts.length + blockers.length > 0 && !isOnlyComponent && { remove: actions.remove }),
        ...(movable.length + issues.length > 0 && { nudge: board.nudge }),
    }
}

/** What the commands can do right now. Menus read it when they open. */
export function boardContext(
    board: FullBoard,
    view: BoardView,
): Required<Pick<CommandContext, "planBoard">> & CommandContext {
    const { ui, actions, images, editor, screens, find, boardPages } = board
    const { tool, keyZone, canUndo, canRedo, isSelectingMore, menuPoint, selectedIds } = ui.get()
    const selection = selectionContext(board)
    const isPlacing = isPlaceTool(tool)

    const placeAt = (picked: typeof tool, at = board.viewCenter()) => {
        const size = isItemTool(picked) ? sizeOfTool(picked, readableSize(board.rf.getZoom())) : CARD_SIZE
        ui.set({ tool: "select" })
        board.placeTool(picked, board.freeSpotNear(at, size), false)
    }

    const leave = () => {
        if (tool !== "select") return ui.set({ tool: "select" })
        if (hasPartSelected(board)) return editor.clearPart()
        actions.clearSelection()
    }

    const planBoard: CommandContext["planBoard"] = {
        ...view,
        keys: keyZone,
        tool,
        pickTool: (picked) => {
            // There is no room to draw beside a screen that is shown alone.
            if (picked !== "select" && picked !== "hand") board.endTwin()
            if (menuPoint && isPlaceTool(picked)) return placeAt(picked, menuPoint)
            ui.set({ tool: picked })
            board.focus()
        },
        ...(isPlacing && { place: () => placeAt(tool) }),
        addImage: () => images.pick(menuPoint),
        addCard: () => ui.set({ cardPicker: { at: menuPoint } }),
        addScreen: () => ui.set({ dialog: { kind: "addScreen", at: menuPoint } }),
        addMockup: () => ui.set({ dialog: { kind: "addMockup", at: menuPoint } }),
        addTemplate: () => actions.addTemplate(menuPoint),
        addNote: () => placeAt("sticky"),
        ...(canUndo && { undo: board.undo }),
        ...(canRedo && { redo: board.redo }),
        paste: () =>
            void navigator.clipboard.readText().then(
                (text) => actions.paste(text, menuPoint),
                () => actions.paste("", menuPoint),
            ),
        selectAll: actions.selectAll,
        isSelectingMore,
        toggleSelectMore: () => ui.set({ isSelectingMore: !isSelectingMore }),
        ...((selectedIds.length > 0 || tool !== "select" || isSelectingMore) && { leave }),
        ...(board.items().length > 0 && { tidy: actions.tidy }),
        ...(screens.inOrder().length > 0 && { play: screens.play }),
        pages: boardPages.context(),
        find: find.open,
        ...(ui.get().find !== undefined && { findNext: find.next, findPrevious: find.previous }),
        zoomIn: board.zoomIn,
        zoomOut: board.zoomOut,
        zoomReset: board.zoomReset,
        fit: () => board.fit(),
        ...(selectedIds.length > 0 && { zoomToSelection: screens.zoomToSelection }),
        // Enter puts down what the person just picked, and does not open what is still selected.
        ...(selection && { selection: isPlacing ? { ...selection, edit: undefined, view: undefined } : selection }),
    }
    return { planBoard, ...screenContext(board) }
}
