import { toast } from "@denrei/kit/components/ui/toast"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { CommandContext } from "@/commands"
import type { DesignPartContext } from "@/commands/plan-design-commands"
import type { Mockup } from "../design/design-types"
import { LAYERS_FRAME } from "../design/editor/editor-state"
import { frameOf } from "../design/editor/measure"
import {
    copyPiece,
    duplicatePart,
    type MoveStep,
    pieceOf,
    removePart,
    type Side,
    spotAfterSelection,
    spotBeside,
    stepSpot,
    wrapPart,
} from "../design/editor/part-changes"
import { optionsOf, partLabel } from "../design/editor/part-text"
import { childrenOf, directionIn, idsIn, SCREEN_SLOT, siblingsOf } from "../design/editor/part-tree"
import { partToCode, screenToCode } from "../design/editor/to-code"
import { applyCommentsText } from "../design/mockups/comment-places"
import { ownComponentOf } from "../design/own-components"
import type { PlanSelection } from "../plan-pane"
import type { FullBoard } from "./board-context"
import { isPlaceTool } from "./board-edits"
import { labelOf, nameOfScreen } from "./flow-nodes"

const askedName = ({ key, name }: Mockup) => (key ? `${key} “${name}”` : `the component “${name}”`)

export const componentsOf = (board: FullBoard) =>
    board.latest.current.mockups.filter(({ kind }) => kind === "component")

/** The screen that is selected, and the part in it. */
function selectionOf({ editor, screens }: FullBoard) {
    const { selected } = editor.getState()
    const mockup = selected ? screens.mockupOf(selected.mockup_id) : undefined
    const parts = mockup?.content.parts ?? undefined
    const part_id = selected?.part_id ?? null
    return { mockup, parts, part_id, part: part_id === null ? undefined : parts?.[part_id] }
}

/** A new part is selected a moment before its screen has it. */
export const hasPartSelected = ({ editor }: FullBoard) => editor.getState().selected?.part_id != null

/** Adds a component after the selected part, or at the end of the selected screen. */
export function addPartOf(board: FullBoard, type: string) {
    const { mockup, parts, part_id } = selectionOf(board)
    if (!mockup || !parts) return toast.add({ title: "Select the screen that it goes on first." })
    board.editor.insert(mockup.mockup_id, pieceOf(type), spotAfterSelection(parts, part_id))
}

function partContext(board: FullBoard): DesignPartContext | undefined {
    const { ui, editor, screens } = board
    const { mockup, parts, part_id, part } = selectionOf(board)
    if (!mockup || !parts || !part_id || !part) return undefined
    const { mockup_id } = mockup
    const components = componentsOf(board)
    const ask = board.ask()

    const moveBy = (step: MoveStep) => {
        const spot = stepSpot(parts, part_id, step)
        return spot && (() => editor.move({ mockup_id, part_id }, mockup_id, spot))
    }
    const selectIt = (id: string | null | undefined) =>
        id ? () => editor.select({ mockup_id, part_id: id }) : undefined
    const addTo = (side: Side, label: string) => () =>
        ui.set({ dialog: { kind: "addPart", mockup_id, spot: spotBeside(parts, part_id, side), label } })

    const siblings = siblingsOf(parts, part)
    const index = siblings.indexOf(part_id)
    const [back, forward] = [moveBy("back"), moveBy("forward")]
    const isRow = directionIn(parts, part.place) === "row"
    const textOption = optionsOf(part, components).find(({ option }) => option.kind === "text")
    const component = ownComponentOf(part.type, components)

    return {
        add: {
            above: addTo("above", "Add above"),
            below: addTo("below", "Add below"),
            left: addTo("left", "Add on the left"),
            right: addTo("right", "Add on the right"),
        },
        move: isRow ? { left: back, right: forward } : { up: back, down: forward },
        moveIn: moveBy("in"),
        moveOut: moveBy("out"),
        select: {
            parent: selectIt(part.place.parent),
            child: selectIt(childrenOf(parts, part_id)[0]),
            previous: selectIt(siblings[index - 1]),
            next: selectIt(siblings[index + 1]),
        },
        editText:
            textOption &&
            (() => {
                const isInLayers = ui.get().keyZone === "layers"
                const frame_id = isInLayers ? LAYERS_FRAME : frameOf(editor.root.current, mockup_id)?.dataset.frame
                if (frame_id) editor.set({ text: { frame_id, part_id, option: textOption.name } })
            }),
        duplicate: () => editor.change(mockup_id, duplicatePart(parts, part_id)),
        wrap: () => editor.change(mockup_id, wrapPart(parts, part_id)),
        copy: () => editor.copy(mockup_id, part_id),
        copyCode: () => void copyToClipboard(partToCode(parts, part_id, editor.mockups()), "code"),
        makeComponent: board.plan().project
            ? () => ui.set({ dialog: { kind: "makeComponent", mockup_id, part_id, piece: copyPiece(parts, part_id) } })
            : undefined,
        editComponent: component && (() => screens.openComponent(component)),
        chooseOpens: () => screens.showPanel("options", "[aria-label='In Play'] button"),
        ask: ask && (() => ask(`About ${partLabel(part, components)} in ${askedName(mockup)}: `)),
        remove: () => editor.change(mockup_id, removePart(parts, part_id)),
    }
}

/** Nothing about screens is offered while the board has none. */
export function screenContext(board: FullBoard): Pick<CommandContext, "planDesign" | "mockup"> {
    const { ui, editor, screens, latest } = board
    if (!board.items().some(({ mockup_id }) => screens.mockupOf(mockup_id))) return {}

    const { tool, keyZone, twinId, theme, isPanelOpen, selectedIds } = ui.get()
    const { mockup, parts, part_id, part } = selectionOf(board)
    const components = componentsOf(board)
    const spot = parts && spotAfterSelection(parts, part_id)
    const id = mockup && screens.itemOfMockup(mockup.mockup_id)?.plan_item_id
    const isWhole = mockup !== undefined && !part
    const firstPart = isWhole && parts && idsIn(parts, SCREEN_SLOT)[0]
    const isScreen = mockup?.kind === "screen"
    const ask = board.ask()

    return {
        planDesign: {
            // The keys belong to the tool that a person just picked.
            keys: isPlaceTool(tool) ? "page" : keyZone,
            part: partContext(board),
            selectFirstPart:
                mockup && firstPart
                    ? () => editor.select({ mockup_id: mockup.mockup_id, part_id: firstPart })
                    : undefined,
            addPart:
                mockup && spot
                    ? () =>
                          ui.set({
                              dialog: { kind: "addPart", mockup_id: mockup.mockup_id, spot, label: "Add component" },
                          })
                    : undefined,
            paste: mockup && spot && editor.getState().copied ? () => editor.paste(mockup.mockup_id, spot) : undefined,
            copyScreenCode: parts
                ? () => void copyToClipboard(screenToCode(parts, latest.current.mockups), "code")
                : undefined,
            closeComponent: isWhole && id && !isScreen ? () => screens.closeComponent(id) : undefined,
            isTwin: twinId !== undefined,
            toggleTwin: screens.toggleTwin,
            isOtherTheme: theme !== undefined && theme !== latest.current.resolvedTheme,
            toggleTheme: screens.toggleTheme,
            arePanelsOpen: isPanelOpen,
            togglePanels: () => screens.setPanelOpen(!isPanelOpen),
            showPanel: screens.showPanel,
        },
        // A component has only its own Duplicate and Delete. The board has those of a screen.
        mockup:
            mockup && selectedIds.length === 1
                ? latest.current.commandsFor?.(mockup, {
                      ...(isScreen && {
                          duplicate: undefined,
                          remove: undefined,
                          setDevice: (device) => editor.setDevice(mockup, device),
                          addComment: () => editor.set({ placing_id: mockup.mockup_id }),
                          applyComments:
                              ask && mockup.comments.some(({ is_resolved }) => !is_resolved)
                                  ? () => ask(applyCommentsText(mockup, components))
                                  : undefined,
                      }),
                  })
                : undefined,
    }
}

export function labelOfItem({ itemOf, screens }: FullBoard, id: string) {
    const item = itemOf(id)
    const mockup = item && screens.mockupOf(item.mockup_id)
    return mockup ? nameOfScreen(mockup) : item && labelOf(item)
}

/** What the next chat message is about. */
export function chatSelection(board: FullBoard): PlanSelection[] {
    const { mockup, part_id, part } = selectionOf(board)
    if (mockup && part)
        return [
            {
                item_id: `${mockup.mockup_id}/${part_id}`,
                label: `${partLabel(part, componentsOf(board))} in ${mockup.key ?? mockup.name}`,
            },
        ]
    return board.ui.get().selectedIds.flatMap((item_id) => {
        const label = board.issueOf(item_id)?.title ?? labelOfItem(board, item_id)
        return label ? [{ item_id, label }] : []
    })
}
