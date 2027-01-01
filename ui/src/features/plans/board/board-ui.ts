import type { Hue } from "@denrei/kit/components/app/initial-mark"
import type { ThemeMode } from "@denrei/kit/theme"
import { createContext, useContext, useSyncExternalStore } from "react"
import type { BoardTool, KeyZone } from "@/commands/plan-board-commands"
import type { ScreenPanel } from "@/commands/plan-design-commands"
import { createStore, type Store } from "@/lib/create-store"
import type { Piece, Spot } from "../design/editor/part-changes"
import type { FullBoard } from "./board-context"
import type { BoardItem, BoardItemKind, Point } from "./board-data"
import type { Guide } from "./geometry"

/** The menus of the selection bar. */
export type BoardPanel = "color" | "text" | "shape" | "arrow"

export type BoardDialog =
    | { kind: "addPart"; mockup_id: string; spot: Spot; label: string }
    | { kind: "makeComponent"; mockup_id: string; part_id: string; piece: Piece }
    | { kind: "addScreen"; at?: Point }
    | { kind: "addMockup"; at?: Point }
    | { kind: "renamePage" }

export type BoardUiState = {
    /** The open page. Nothing, or one that is gone, means the first. */
    pageId?: string
    tool: BoardTool
    /** Items, issues of the plan and arrows between issues. */
    selectedIds: readonly string[]
    /** A tap or Tab adds to the selection. */
    isSelectingMore: boolean
    isDragging: boolean
    editingId?: string
    /** A change is on its way to the server. */
    isSaving: boolean
    /** The arrow keys moved something that is not saved yet. */
    isNudged: boolean
    /** The text that is being edited is not the one it was. */
    isTextChanged: boolean
    panel?: BoardPanel
    /** The picker for a real issue, epic or release is open, for a card at this place. */
    cardPicker?: { at?: Point }
    /** Asks which epic new issues go into. */
    pickEpic?: (epic_item_id: string) => void
    pagePicker?: "go" | "move"
    openImageId?: string
    /** What was under the last press that can open the menu. */
    press?: { id?: string; at: Point }
    /** Where the quick menu was opened, so that is where things go. */
    menuPoint?: Point
    keyZone: KeyZone
    canUndo: boolean
    canRedo: boolean
    isUploading: boolean
    lastHues: Partial<Record<BoardItemKind, Hue>>
    penWidth: number
    /** The components that this person opened on the board, and the arrows to them. */
    openItems: readonly BoardItem[]
    /** The screen that is shown alone, as a phone and as a desktop. */
    twinId?: string
    /** What a person looks for, while the search field is open. */
    find?: string
    /** The screen that Play starts from. */
    playId?: string
    /** Of the screens, when a person chose another one than the app has. */
    theme?: ThemeMode
    /** Components, layers and options lie over the board. */
    isPanelOpen: boolean
    screenPanel: ScreenPanel
    dialog?: BoardDialog
}

const PEN_WIDTH = 4

const initialState: BoardUiState = {
    tool: "select",
    selectedIds: [],
    isSelectingMore: false,
    isDragging: false,
    isSaving: false,
    isNudged: false,
    isTextChanged: false,
    keyZone: "page",
    canUndo: false,
    canRedo: false,
    isUploading: false,
    lastHues: {},
    penWidth: PEN_WIDTH,
    openItems: [],
    isPanelOpen: false,
    screenPanel: "components",
}

/** What a drag shows. It changes with every step, so it has its own store and nothing else hears of it. */
export type BoardMarks = {
    guides: readonly Guide[]
    dropFrameId?: string
    /** The arrow that is being drawn, and the item it would be tied to. */
    link?: { from: Point; to: Point; overId?: string }
}

export const NO_MARKS: BoardMarks = { guides: [], dropFrameId: undefined, link: undefined }

export type BoardUi = Store<BoardUiState>
export const createBoardUi = (pageId?: string): BoardUi => createStore({ ...initialState, pageId })

const BoardContext = createContext<FullBoard | null>(null)
export const BoardProvider = BoardContext.Provider

export function useBoard(): FullBoard {
    const board = useContext(BoardContext)
    if (!board) throw new Error("useBoard needs a BoardProvider")
    return board
}

/** `select` returns a value that stays the same while nothing it reads has changed. */
export function useBoardUi<Value>(select: (state: BoardUiState) => Value): Value {
    const { ui } = useBoard()
    return useSyncExternalStore(ui.subscribe, () => select(ui.get()))
}

export function useBoardMarks<Value>(select: (marks: BoardMarks) => Value): Value {
    const { marks } = useBoard()
    return useSyncExternalStore(marks.subscribe, () => select(marks.get()))
}
