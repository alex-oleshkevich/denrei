import type { Hotkey } from "@tanstack/react-hotkeys"
import type { KeyZone } from "./plan-board-commands"
import type { Command } from "./registry"

export type ScreenPanel = "components" | "layers" | "options"

type Side = "above" | "below" | "left" | "right"
type Arrow = "up" | "down" | "left" | "right"

/** An action that is not there cannot be done now. */
export type DesignPartContext = {
    add: Record<Side, () => void>
    /** Along the row or column that the part is in. */
    move: Partial<Record<Arrow, () => void>>
    moveIn?(): void
    moveOut?(): void
    select: Partial<Record<"parent" | "child" | "previous" | "next", () => void>>
    editText?(): void
    duplicate(): void
    wrap(): void
    copy(): void
    copyCode(): void
    makeComponent?(): void
    editComponent?(): void
    /** Goes to the option for the screen that a click on the part opens in Play. */
    chooseOpens(): void
    ask?(): void
    remove(): void
}

/** The screens on the board. Nothing of it is there while the board has none. */
export type PlanDesignContext = {
    keys: KeyZone
    part?: DesignPartContext
    selectFirstPart?(): void
    addPart?(): void
    paste?(): void
    copyScreenCode?(): void
    closeComponent?(): void
    isTwin: boolean
    toggleTwin(): void
    isOtherTheme: boolean
    toggleTheme(): void
    arePanelsOpen: boolean
    togglePanels(): void
    showPanel(panel: ScreenPanel): void
}

type DesignCommand = Pick<
    Command,
    "id" | "title" | "keywords" | "startsGroup" | "destructive" | "movesFocus" | "checked"
> & {
    hotkey?: Hotkey
    otherHotkey?: Hotkey
    /** Where the key works. The board and the layers when it is left out. */
    keysIn?: readonly KeyZone[]
    /** Without a selected part the key belongs to a tool of the board. */
    isPartKey?: true
    /** The action, or nothing while it cannot be done. */
    action: (design: PlanDesignContext) => (() => void) | undefined
}

const ANYWHERE = ["board", "layers", "panel", "page"] as const
const FOR_LETTERS = ["board", "panel", "page"] as const
const ON_PARTS = ["board", "layers"] as const
const ON_BOARD = ["board"] as const

const designCommand = ({ action, keysIn = ON_PARTS, isPartKey, ...command }: DesignCommand): Command => ({
    ...command,
    section: "Screen",
    scope: "planDesign",
    hotkeyWhen: ({ planDesign }) =>
        planDesign !== undefined &&
        keysIn.some((keys) => keys === planDesign.keys) &&
        (!isPartKey || planDesign.part !== undefined),
    when: ({ planDesign }) => planDesign !== undefined && action(planDesign) !== undefined,
    run: ({ planDesign }) => action(planDesign)?.(),
})

const sideRows: readonly (readonly [side: Side, hotkey: Hotkey])[] = [
    ["above", "Mod+ArrowUp"],
    ["below", "Mod+ArrowDown"],
    ["left", "Mod+ArrowLeft"],
    ["right", "Mod+ArrowRight"],
]

const arrowRows: readonly (readonly [arrow: Arrow, hotkey: Hotkey])[] = [
    ["up", "ArrowUp"],
    ["down", "ArrowDown"],
    ["left", "ArrowLeft"],
    ["right", "ArrowRight"],
]

const isInLayers = ({ keys }: PlanDesignContext) => keys === "layers"

/** The actions of the selected part, in the order of its menu. */
const partCommands: readonly DesignCommand[] = [
    {
        id: "design-edit-text",
        title: "Edit text",
        keywords: ["type", "rename"],
        hotkey: "Enter",
        movesFocus: true,
        action: ({ part }) => part?.editText,
    },
    {
        id: "design-opens",
        title: "Choose the screen it opens…",
        keywords: ["play", "link", "prototype", "click"],
        movesFocus: true,
        action: ({ part }) => part?.chooseOpens,
    },
    {
        id: "design-ask",
        title: "Ask about this part",
        keywords: ["agent", "chat"],
        movesFocus: true,
        action: ({ part }) => part?.ask,
    },
    ...sideRows.map(
        ([side, hotkey], index): DesignCommand => ({
            id: `design-add-${side}`,
            title: side === "above" || side === "below" ? `Add ${side}…` : `Add on the ${side}…`,
            keywords: ["insert", "new", "component"],
            ...(index === 0 && { startsGroup: true as const }),
            hotkey,
            action: ({ part }) => part?.add[side],
        }),
    ),
    ...arrowRows.map(
        ([arrow, hotkey], index): DesignCommand => ({
            id: `design-move-${arrow}`,
            title: `Move ${arrow}`,
            keywords: ["reorder", "sort"],
            ...(index === 0 && { startsGroup: true as const }),
            hotkey,
            keysIn: ON_BOARD,
            action: (design) => (isInLayers(design) ? undefined : design.part?.move[arrow]),
        }),
    ),
    // The plain arrows walk through the tree of layers, so there the part moves with Alt.
    {
        id: "design-layer-up",
        title: "Move up",
        keywords: ["reorder", "sort"],
        startsGroup: true,
        hotkey: "Alt+ArrowUp",
        action: (design) => (isInLayers(design) ? (design.part?.move.up ?? design.part?.move.left) : undefined),
    },
    {
        id: "design-layer-down",
        title: "Move down",
        keywords: ["reorder", "sort"],
        hotkey: "Alt+ArrowDown",
        action: (design) => (isInLayers(design) ? (design.part?.move.down ?? design.part?.move.right) : undefined),
    },
    {
        id: "design-move-in",
        title: "Move into the part beside it",
        keywords: ["nest", "level", "indent"],
        hotkey: "Alt+ArrowRight",
        action: ({ part }) => part?.moveIn,
    },
    {
        id: "design-move-out",
        title: "Move out one level",
        keywords: ["unnest", "level", "outdent"],
        hotkey: "Alt+ArrowLeft",
        action: ({ part }) => part?.moveOut,
    },
    {
        id: "design-duplicate",
        title: "Duplicate part",
        keywords: ["copy"],
        startsGroup: true,
        hotkey: "Mod+D",
        action: ({ part }) => part?.duplicate,
    },
    {
        id: "design-wrap",
        title: "Wrap in a stack",
        keywords: ["group", "row", "column"],
        hotkey: "Mod+G",
        action: ({ part }) => part?.wrap,
    },
    { id: "design-copy", title: "Copy part", hotkey: "Mod+C", action: ({ part }) => part?.copy },
    { id: "design-paste", title: "Paste part", hotkey: "Mod+V", action: ({ paste }) => paste },
    {
        id: "design-copy-code",
        title: "Copy part as code",
        keywords: ["jsx", "react"],
        hotkey: "Mod+Shift+C",
        action: ({ part }) => part?.copyCode,
    },
    {
        id: "design-make-component",
        title: "Make component…",
        keywords: ["reuse", "own", "project"],
        startsGroup: true,
        action: ({ part }) => part?.makeComponent,
    },
    {
        id: "design-edit-component",
        title: "Edit component",
        keywords: ["open", "source"],
        movesFocus: true,
        action: ({ part }) => part?.editComponent,
    },
    {
        id: "design-delete",
        title: "Delete part",
        keywords: ["remove"],
        destructive: true,
        startsGroup: true,
        hotkey: "Backspace",
        otherHotkey: "Delete",
        action: ({ part }) => part?.remove,
    },
]

const canvasCommands: readonly DesignCommand[] = [
    {
        id: "design-add",
        title: "Add component…",
        keywords: ["insert", "part", "button"],
        hotkey: "A",
        keysIn: FOR_LETTERS,
        isPartKey: true,
        action: ({ addPart }) => addPart,
    },
    {
        id: "design-select-first-part",
        title: "Select the first part",
        keywords: ["inside", "edit"],
        hotkey: "Enter",
        keysIn: ON_BOARD,
        action: ({ selectFirstPart }) => selectFirstPart,
    },
    {
        id: "design-select-parent",
        title: "Select parent",
        hotkey: "Shift+ArrowUp",
        keysIn: ON_BOARD,
        action: ({ part }) => part?.select.parent,
    },
    {
        id: "design-select-child",
        title: "Select first child",
        hotkey: "Shift+ArrowDown",
        keysIn: ON_BOARD,
        action: ({ part }) => part?.select.child,
    },
    {
        id: "design-select-previous",
        title: "Select previous part",
        hotkey: "Shift+ArrowLeft",
        keysIn: ON_BOARD,
        action: ({ part }) => part?.select.previous,
    },
    {
        id: "design-select-next",
        title: "Select next part",
        hotkey: "Shift+ArrowRight",
        keysIn: ON_BOARD,
        action: ({ part }) => part?.select.next,
    },
    {
        id: "design-copy-screen-code",
        title: "Copy screen as code",
        keywords: ["jsx", "react"],
        startsGroup: true,
        action: ({ copyScreenCode }) => copyScreenCode,
    },
    {
        id: "design-close-component",
        title: "Close component",
        hotkey: "Backspace",
        otherHotkey: "Delete",
        keysIn: ON_BOARD,
        startsGroup: true,
        movesFocus: true,
        action: ({ closeComponent }) => closeComponent,
    },
    {
        id: "design-widths",
        title: "Show phone and desktop side by side",
        keywords: ["375", "1280", "responsive", "width"],
        hotkey: "W",
        keysIn: FOR_LETTERS,
        checked: ({ planDesign }) => planDesign?.isTwin === true,
        action: ({ toggleTwin }) => toggleTwin,
    },
    {
        id: "design-theme",
        title: "Show screens in the other theme",
        keywords: ["dark", "light", "mode"],
        hotkey: "D",
        keysIn: FOR_LETTERS,
        isPartKey: true,
        checked: ({ planDesign }) => planDesign?.isOtherTheme === true,
        action: ({ toggleTheme }) => toggleTheme,
    },
    {
        id: "design-panels",
        title: "Show panels",
        keywords: ["hide", "sidebar"],
        hotkey: "Mod+\\",
        keysIn: ANYWHERE,
        checked: ({ planDesign }) => planDesign?.arePanelsOpen === true,
        action: ({ togglePanels }) => togglePanels,
    },
    {
        id: "design-show-components",
        title: "Go to components",
        movesFocus: true,
        action:
            ({ showPanel }) =>
            () =>
                showPanel("components"),
    },
    {
        id: "design-show-layers",
        title: "Go to layers",
        keywords: ["tree"],
        movesFocus: true,
        action:
            ({ showPanel }) =>
            () =>
                showPanel("layers"),
    },
    {
        id: "design-show-options",
        title: "Go to options",
        keywords: ["properties", "settings"],
        movesFocus: true,
        action:
            ({ showPanel }) =>
            () =>
                showPanel("options"),
    },
]

export const DESIGN_PART_COMMAND_IDS = partCommands.map(({ id }) => id)
/** What the menu of the board offers when it has screens. */
export const DESIGN_VIEW_COMMAND_IDS = ["design-widths", "design-theme", "design-panels"]

export const planDesignCommands: readonly Command[] = [...canvasCommands, ...partCommands].map(designCommand)
