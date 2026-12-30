import type { Hotkey } from "@tanstack/react-hotkeys"
import { planMockupCommands } from "./plan-mockup-commands"
import type { Command } from "./registry"

export type BoardShape = "box" | "step" | "ellipse" | "decision" | "actor" | "triangle" | "io" | "data"

/** Where the keyboard is: on the board, in the layers or the options of a screen, elsewhere, or in a text. */
export type KeyZone = "board" | "layers" | "panel" | "page" | "typing"

/** What a press on the board does. */
export type BoardTool =
    | BoardShape
    | "select"
    | "hand"
    | "issue"
    | "sticky"
    | "text"
    | "arrow"
    | "pen"
    | "eraser"
    | "frame"

export type BoardSelectionContext = {
    edit?(): void
    view?(): void
    open?(): void
    ask?(): void
    convert?(): void
    connect?(): void
    /** Asks for the page. */
    moveToPage?(): void
    addStep?(side: "right" | "bottom"): void
    addAnswer?(): void
    changeColor?(): void
    changeText?(): void
    changeShape?(): void
    changeArrow?(): void
    replaceImage?(): void
    resetSize?(): void
    isLater?: boolean
    setLater?(is_later: boolean): void
    isLocked?: boolean
    toggleLock?(): void
    reorder?(toFront: boolean): void
    frame?(): void
    copy?(): void
    cut?(): void
    duplicate?(): void
    remove?(): void
    nudge?(dx: number, dy: number): void
    resize?(dw: number, dh: number): void
}

export type PlanBoardContext = {
    keys: KeyZone
    tool: BoardTool
    pickTool(tool: BoardTool): void
    /** Puts what the tool makes in the middle of the view. */
    place?(): void
    addImage(): void
    addCard(): void
    addScreen(): void
    addMockup(): void
    addTemplate(): void
    addNote(): void
    undo?(): void
    redo?(): void
    paste(): void
    selectAll(): void
    isSelectingMore: boolean
    toggleSelectMore(): void
    leave?(): void
    tidy?(): void
    /** Clicks through the screens, from the selected one or the first. */
    play?(): void
    pages: PlanPagesContext
    /** Opens the search field. */
    find(): void
    findNext?(): void
    findPrevious?(): void
    zoomIn(): void
    zoomOut(): void
    zoomReset(): void
    fit(): void
    zoomToSelection?(): void
    hasMinimap: boolean
    toggleMinimap(): void
    hasBlockers: boolean
    toggleBlockers(): void
    selection?: BoardSelectionContext
}

/** What can be done with the open page. A plan with one page has nowhere to go. */
export type PlanPagesContext = {
    go?(): void
    openNext?(): void
    openPrevious?(): void
    add(): void
    rename(): void
    moveEarlier?(): void
    moveLater?(): void
    remove?(): void
}

/** The screens are open one at a time, as if they were the app. */
export type PlanPlayContext = {
    back?(): void
    next(): void
    restart(): void
    toggleTheme(): void
    toggleWidth(): void
    close(): void
}

const STEP = 16
const BIG_STEP = 80

const toolRows: readonly (readonly [tool: BoardTool, title: string, keywords: readonly string[], hotkey?: Hotkey])[] = [
    ["select", "Select", ["pointer", "move", "tool"], "V"],
    ["hand", "Move around", ["hand", "pan", "tool"], "H"],
    ["issue", "Draft issue", ["card", "new", "task"], "M"],
    ["sticky", "Sticky note", ["idea", "question"], "N"],
    ["step", "Step", ["shape", "process", "flow"], "S"],
    ["decision", "Decision", ["shape", "diamond", "question", "flow"], "D"],
    ["actor", "Start or end", ["shape", "pill", "actor", "flow"], "O"],
    ["box", "Rectangle", ["shape", "box"], "R"],
    ["ellipse", "Ellipse", ["shape", "circle", "oval"]],
    ["triangle", "Triangle", ["shape"]],
    ["io", "Input or output", ["shape", "parallelogram"]],
    ["data", "Data", ["shape", "database", "cylinder"]],
    ["text", "Text", ["label", "heading"], "T"],
    ["arrow", "Arrow", ["line", "connect", "link"], "A"],
    ["pen", "Pen", ["draw", "ink", "drawing"], "P"],
    ["eraser", "Eraser", ["rub", "drawing"], "E"],
    ["frame", "Frame", ["group", "section", "area"], "F"],
]

export const boardToolTitles = Object.fromEntries(toolRows.map(([tool, title]) => [tool, title])) as Record<
    BoardTool,
    string
>

export const boardToolHotkeys: Partial<Record<BoardTool, Hotkey>> = Object.fromEntries(
    toolRows.map(([tool, , , hotkey]) => [tool, hotkey]),
)

const NO_LETTERS: readonly (KeyZone | undefined)[] = ["typing", "layers", undefined]
const hasLetters = (keys: KeyZone | undefined) => !NO_LETTERS.includes(keys)

const toolCommands = toolRows.map(
    ([tool, title, keywords, hotkey]): Command => ({
        id: `plan-board-tool-${tool}`,
        title,
        section: "Board",
        keywords,
        hotkey,
        hotkeyWhen: ({ planBoard }) => hasLetters(planBoard?.keys),
        scope: "planBoard",
        movesFocus: true,
        run: ({ planBoard }) => planBoard.pickTool(tool),
    }),
)

type ActionRow = Pick<
    Command,
    "id" | "title" | "hotkey" | "otherHotkey" | "keywords" | "destructive" | "startsGroup" | "movesFocus"
> & {
    /** The key means something else on a button or in the browser, so it works only with the keyboard on the board. */
    isBoardKey?: true
    /** It works in the layers too, where a letter means nothing. */
    isEverywhere?: true
    isOn?(board: PlanBoardContext): boolean
    /** The action, or nothing while it makes no sense. */
    action(board: PlanBoardContext): (() => void) | undefined
}

const toCommand = ({ isBoardKey, isEverywhere, isOn, action, ...row }: ActionRow): Command => ({
    ...row,
    section: "Board",
    scope: "planBoard",
    hotkeyWhen: ({ planBoard }) =>
        isBoardKey
            ? planBoard?.keys === "board"
            : hasLetters(planBoard?.keys) || (isEverywhere === true && planBoard?.keys === "layers"),
    ...(isOn && { checked: ({ planBoard }) => planBoard !== undefined && isOn(planBoard) }),
    when: ({ planBoard }) => planBoard !== undefined && action(planBoard) !== undefined,
    run: ({ planBoard }) => action(planBoard)?.(),
})

const itemRows: readonly ActionRow[] = [
    {
        id: "plan-board-edit",
        title: "Edit text",
        hotkey: "Enter",
        keywords: ["rename", "label", "title"],
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.edit,
    },
    {
        id: "plan-board-view-image",
        title: "View image",
        hotkey: "Enter",
        keywords: ["open", "large"],
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.view,
    },
    {
        id: "plan-board-open",
        title: "Open",
        hotkey: "Mod+Enter",
        keywords: ["issue", "epic", "release"],
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.open,
    },
    {
        id: "plan-board-ask",
        title: "Ask about this",
        keywords: ["agent", "chat"],
        movesFocus: true,
        action: ({ selection }) => selection?.ask,
    },
    {
        id: "plan-board-convert",
        title: "Convert to issues",
        hotkey: "Shift+M",
        keywords: ["draft", "sticky", "shape", "turn"],
        movesFocus: true,
        action: ({ selection }) => selection?.convert,
    },
    {
        id: "plan-board-later",
        title: "Move to Later",
        keywords: ["draft", "issue", "postpone"],
        action: ({ selection }) => (selection?.isLater === false ? () => selection.setLater?.(true) : undefined),
    },
    {
        id: "plan-board-now",
        title: "Move to Now",
        keywords: ["draft", "issue", "later"],
        action: ({ selection }) => (selection?.isLater ? () => selection.setLater?.(false) : undefined),
    },
    {
        id: "plan-board-connect",
        title: "Connect with an arrow",
        hotkey: "Shift+A",
        keywords: ["link", "blocker", "blocks"],
        startsGroup: true,
        action: ({ selection }) => selection?.connect,
    },
    {
        id: "plan-board-step-right",
        title: "Add step to the right",
        hotkey: "Mod+ArrowRight",
        keywords: ["connected", "next", "flow"],
        startsGroup: true,
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.addStep && (() => selection.addStep?.("right")),
    },
    {
        id: "plan-board-step-below",
        title: "Add step below",
        hotkey: "Mod+ArrowDown",
        keywords: ["connected", "next", "flow"],
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.addStep && (() => selection.addStep?.("bottom")),
    },
    {
        id: "plan-board-add-answer",
        title: "Add answer",
        keywords: ["decision", "branch", "yes", "no"],
        movesFocus: true,
        action: ({ selection }) => selection?.addAnswer,
    },
    {
        id: "plan-board-color",
        title: "Change color…",
        keywords: ["hue"],
        startsGroup: true,
        action: ({ selection }) => selection?.changeColor,
    },
    {
        id: "plan-board-text-style",
        title: "Change text style…",
        keywords: ["bold", "size", "align", "left", "center"],
        action: ({ selection }) => selection?.changeText,
    },
    {
        id: "plan-board-shape",
        title: "Change shape…",
        keywords: ["step", "decision", "rectangle"],
        action: ({ selection }) => selection?.changeShape,
    },
    {
        id: "plan-board-arrow-style",
        title: "Change arrow style…",
        keywords: ["line", "straight", "elbow", "curved", "head"],
        action: ({ selection }) => selection?.changeArrow,
    },
    {
        id: "plan-board-replace-image",
        title: "Replace image…",
        keywords: ["upload"],
        action: ({ selection }) => selection?.replaceImage,
    },
    {
        id: "plan-board-reset-size",
        title: "Show image at its own size",
        keywords: ["original", "reset"],
        action: ({ selection }) => selection?.resetSize,
    },
    {
        id: "plan-board-group",
        title: "Put in a frame",
        hotkey: "Mod+G",
        keywords: ["group", "section"],
        startsGroup: true,
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.frame,
    },
    {
        id: "plan-board-move-page",
        title: "Move to board page…",
        keywords: ["another", "new"],
        action: ({ selection }) => selection?.moveToPage,
    },
    {
        id: "plan-board-lock",
        title: "Lock",
        hotkey: "L",
        keywords: ["pin", "fix"],
        action: ({ selection }) => (selection?.isLocked === false ? selection.toggleLock : undefined),
    },
    {
        id: "plan-board-unlock",
        title: "Unlock",
        hotkey: "L",
        keywords: ["pin", "fix"],
        action: ({ selection }) => (selection?.isLocked ? selection.toggleLock : undefined),
    },
    {
        id: "plan-board-front",
        title: "Bring to front",
        hotkey: "]",
        keywords: ["order", "above", "layer"],
        action: ({ selection }) => selection?.reorder && (() => selection.reorder?.(true)),
    },
    {
        id: "plan-board-back",
        title: "Send to back",
        hotkey: "[",
        keywords: ["order", "behind", "layer"],
        action: ({ selection }) => selection?.reorder && (() => selection.reorder?.(false)),
    },
    {
        id: "plan-board-duplicate",
        title: "Duplicate",
        hotkey: "Mod+D",
        keywords: ["copy", "clone"],
        startsGroup: true,
        isBoardKey: true,
        action: ({ selection }) => selection?.duplicate,
    },
    {
        id: "plan-board-copy",
        title: "Copy",
        hotkey: "Mod+C",
        keywords: ["clipboard"],
        isBoardKey: true,
        action: ({ selection }) => selection?.copy,
    },
    {
        id: "plan-board-cut",
        title: "Cut",
        hotkey: "Mod+X",
        keywords: ["clipboard"],
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.cut,
    },
    {
        id: "plan-board-delete",
        title: "Delete",
        hotkey: "Backspace",
        otherHotkey: "Delete",
        keywords: ["remove"],
        destructive: true,
        startsGroup: true,
        isBoardKey: true,
        movesFocus: true,
        action: ({ selection }) => selection?.remove,
    },
]

const directions = [
    { move: "left", size: "narrower", key: "ArrowLeft", dx: -1, dy: 0 },
    { move: "right", size: "wider", key: "ArrowRight", dx: 1, dy: 0 },
    { move: "up", size: "shorter", key: "ArrowUp", dx: 0, dy: -1 },
    { move: "down", size: "taller", key: "ArrowDown", dx: 0, dy: 1 },
] as const

const arrowKeyRows = directions.flatMap(({ move, size, key, dx, dy }): ActionRow[] => [
    {
        id: `plan-board-nudge-${move}`,
        title: `Move ${move}`,
        hotkey: key,
        keywords: ["nudge"],
        isBoardKey: true,
        action: ({ selection }) => selection?.nudge && (() => selection.nudge?.(dx * STEP, dy * STEP)),
    },
    {
        id: `plan-board-nudge-far-${move}`,
        title: `Move far ${move}`,
        hotkey: `Shift+${key}`,
        keywords: ["nudge"],
        isBoardKey: true,
        action: ({ selection }) => selection?.nudge && (() => selection.nudge?.(dx * BIG_STEP, dy * BIG_STEP)),
    },
    {
        id: `plan-board-size-${size}`,
        title: `Make ${size}`,
        hotkey: `Alt+Shift+${key}`,
        keywords: ["resize", "size"],
        isBoardKey: true,
        action: ({ selection }) => selection?.resize && (() => selection.resize?.(dx * STEP, dy * STEP)),
    },
])

const addRows: readonly ActionRow[] = [
    {
        id: "plan-board-add-image",
        title: "Image…",
        hotkey: "I",
        keywords: ["picture", "screenshot", "upload"],
        action: ({ addImage }) => addImage,
    },
    {
        id: "plan-board-add-card",
        title: "Existing issue, epic or release…",
        hotkey: "#",
        keywords: ["card", "link", "reference"],
        action: ({ addCard }) => addCard,
    },
    {
        id: "plan-board-add-screen",
        title: "Screen…",
        hotkey: "Shift+S",
        keywords: ["mockup", "design", "phone", "desktop", "html", "template"],
        action: ({ addScreen }) => addScreen,
    },
    {
        id: "plan-board-add-mockup",
        title: "Add an existing mockup…",
        keywords: ["copy", "screen", "design", "duplicate"],
        action: ({ addMockup }) => addMockup,
    },
    {
        id: "plan-board-add-template",
        title: "Flow from a template",
        keywords: ["start", "decision", "end", "example"],
        action: ({ addTemplate }) => addTemplate,
    },
]

const placeRow: ActionRow = {
    id: "plan-board-place",
    title: "Place in the middle",
    hotkey: "Enter",
    keywords: ["add", "tool"],
    isBoardKey: true,
    movesFocus: true,
    action: ({ place }) => place,
}

const boardRows: readonly ActionRow[] = [
    { id: "plan-board-undo", title: "Undo", hotkey: "Mod+Z", isEverywhere: true, action: ({ undo }) => undo },
    { id: "plan-board-redo", title: "Redo", hotkey: "Mod+Shift+Z", isEverywhere: true, action: ({ redo }) => redo },
    {
        id: "plan-board-paste",
        title: "Paste",
        keywords: ["clipboard"],
        startsGroup: true,
        action: ({ paste }) => paste,
    },
    {
        id: "plan-board-select-all",
        title: "Select all",
        hotkey: "Mod+A",
        isBoardKey: true,
        action: ({ selectAll }) => selectAll,
    },
    {
        id: "plan-board-select-more",
        title: "Select more than one",
        hotkey: "X",
        keywords: ["multiple", "add", "tap", "tab"],
        isOn: ({ isSelectingMore }) => isSelectingMore,
        action: ({ toggleSelectMore }) => toggleSelectMore,
    },
    {
        id: "plan-board-leave",
        title: "Clear selection",
        hotkey: "Escape",
        keywords: ["deselect", "leave", "tool", "cancel"],
        action: ({ leave }) => leave,
    },
    {
        id: "plan-board-find",
        title: "Find on the board…",
        hotkey: "Mod+F",
        keywords: ["search", "text", "look"],
        startsGroup: true,
        isEverywhere: true,
        action: ({ find }) => find,
    },
    {
        id: "plan-board-find-next",
        title: "Next match",
        keywords: ["find", "search"],
        action: ({ findNext }) => findNext,
    },
    {
        id: "plan-board-find-previous",
        title: "Previous match",
        keywords: ["find", "search"],
        action: ({ findPrevious }) => findPrevious,
    },
    {
        id: "plan-board-play",
        title: "Play screens",
        hotkey: "Shift+P",
        keywords: ["prototype", "preview", "click", "flow", "start"],
        startsGroup: true,
        movesFocus: true,
        action: ({ play }) => play,
    },
    {
        id: "plan-board-tidy",
        title: "Tidy up",
        hotkey: "Shift+T",
        keywords: ["layout", "arrange", "clean", "order"],
        startsGroup: true,
        action: ({ tidy }) => tidy,
    },
    {
        id: "plan-board-toggle-blockers",
        title: "Show what blocks what",
        keywords: ["blockers", "arrows", "issues", "hide", "toggle"],
        startsGroup: true,
        isOn: ({ hasBlockers }) => hasBlockers,
        action: ({ toggleBlockers }) => toggleBlockers,
    },
    {
        id: "plan-board-toggle-minimap",
        title: "Show minimap",
        keywords: ["overview", "map", "hide", "toggle"],
        isOn: ({ hasMinimap }) => hasMinimap,
        action: ({ toggleMinimap }) => toggleMinimap,
    },
    {
        id: "plan-board-zoom-in",
        title: "Zoom in",
        hotkey: "Mod+=",
        isBoardKey: true,
        startsGroup: true,
        action: ({ zoomIn }) => zoomIn,
    },
    {
        id: "plan-board-zoom-out",
        title: "Zoom out",
        hotkey: "Mod+-",
        isBoardKey: true,
        action: ({ zoomOut }) => zoomOut,
    },
    {
        id: "plan-board-zoom-reset",
        title: "Zoom to 100%",
        hotkey: "Shift+[Digit0]",
        action: ({ zoomReset }) => zoomReset,
    },
    {
        id: "plan-board-fit",
        title: "Show the whole board",
        hotkey: "Shift+[Digit1]",
        keywords: ["zoom", "fit", "all"],
        isEverywhere: true,
        action: ({ fit }) => fit,
    },
    {
        id: "plan-board-zoom-selection",
        title: "Zoom to selection",
        hotkey: "Shift+[Digit2]",
        keywords: ["view", "center"],
        isEverywhere: true,
        action: ({ zoomToSelection }) => zoomToSelection,
    },
]

const pageRows: readonly ActionRow[] = [
    {
        id: "plan-board-page-go",
        title: "Go to board page…",
        keywords: ["switch", "open"],
        action: ({ pages }) => pages.go,
    },
    {
        id: "plan-board-page-next",
        title: "Next board page",
        hotkey: "PageDown",
        isBoardKey: true,
        action: ({ pages }) => pages.openNext,
    },
    {
        id: "plan-board-page-previous",
        title: "Previous board page",
        hotkey: "PageUp",
        isBoardKey: true,
        action: ({ pages }) => pages.openPrevious,
    },
    {
        id: "plan-board-page-new",
        title: "New board page",
        keywords: ["add", "create", "board"],
        movesFocus: true,
        action: ({ pages }) => pages.add,
    },
    {
        id: "plan-board-page-rename",
        title: "Rename board page…",
        keywords: ["name"],
        action: ({ pages }) => pages.rename,
    },
    {
        id: "plan-board-page-earlier",
        title: "Move board page earlier",
        keywords: ["order", "up", "before"],
        action: ({ pages }) => pages.moveEarlier,
    },
    {
        id: "plan-board-page-later",
        title: "Move board page later",
        keywords: ["order", "down", "after"],
        action: ({ pages }) => pages.moveLater,
    },
    {
        id: "plan-board-page-delete",
        title: "Delete board page",
        keywords: ["remove", "trash"],
        destructive: true,
        startsGroup: true,
        movesFocus: true,
        action: ({ pages }) => pages.remove,
    },
]

const playRows: readonly (Pick<Command, "id" | "title" | "hotkey" | "otherHotkey" | "keywords"> & {
    action(play: PlanPlayContext): (() => void) | undefined
})[] = [
    {
        id: "plan-play-back",
        title: "Back to the screen before",
        hotkey: "ArrowLeft",
        otherHotkey: "Backspace",
        action: ({ back }) => back,
    },
    {
        id: "plan-play-next",
        title: "Follow an arrow to the next screen",
        hotkey: "ArrowRight",
        keywords: ["forward"],
        action: ({ next }) => next,
    },
    { id: "plan-play-restart", title: "Restart", hotkey: "R", keywords: ["first"], action: ({ restart }) => restart },
    {
        id: "plan-play-theme",
        title: "Show screens in the other theme",
        hotkey: "D",
        keywords: ["dark", "light"],
        action: ({ toggleTheme }) => toggleTheme,
    },
    {
        id: "plan-play-width",
        title: "Switch between phone and desktop width",
        hotkey: "W",
        keywords: ["375", "1280"],
        action: ({ toggleWidth }) => toggleWidth,
    },
    { id: "plan-play-close", title: "Close Play", hotkey: "Escape", keywords: ["leave"], action: ({ close }) => close },
]

const NOT_IN_ADD_MENU: readonly BoardTool[] = ["select", "hand", "arrow", "pen", "eraser"]

const idsIn = (rows: readonly { id: string }[]) => rows.map(({ id }) => id)

const DELETE_ID = "plan-board-delete"
/** What a selection offers, with the actions of a single screen before Delete. */
export const BOARD_ITEM_COMMAND_IDS = [
    ...idsIn(itemRows).filter((id) => id !== DELETE_ID),
    "plan-board-zoom-selection",
    "design-copy-screen-code",
    ...idsIn(planMockupCommands.filter(({ scope }) => scope === "mockup")),
    "design-close-component",
    DELETE_ID,
]
/** What an empty place on the board offers. */
export const BOARD_ADD_COMMAND_IDS = [
    ...toolRows.filter(([tool]) => !NOT_IN_ADD_MENU.includes(tool)).map(([tool]) => `plan-board-tool-${tool}`),
    ...idsIn(addRows),
    "plan-board-paste",
    "plan-board-select-all",
]
export const BOARD_COMMAND_IDS = idsIn(boardRows)
/** What the menu of the pages offers below their names. */
export const BOARD_PAGE_COMMAND_IDS = idsIn(pageRows.slice(3))

export const planBoardCommands: readonly Command[] = [
    ...toolCommands,
    ...[...addRows, ...itemRows, placeRow, ...arrowKeyRows, ...boardRows, ...pageRows].map(toCommand),
    ...playRows.map(
        ({ action, ...row }): Command => ({
            ...row,
            section: "Board",
            scope: "planPlay",
            when: ({ planPlay }) => planPlay !== undefined && action(planPlay) !== undefined,
            run: ({ planPlay }) => action(planPlay)?.(),
        }),
    ),
]
