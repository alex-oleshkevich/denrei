import type { PointerEvent } from "react"
import { createPortal } from "react-dom"
import type { Mockup } from "../design-types"
import { type DesignEditorStore, useEditorState } from "./editor-state"
import { rowSide, rowSpot } from "./layer-rows"
import { dropAt, type Point, partAt } from "./measure"
import { pickPart, pieceOf, type Spot } from "./part-changes"
import { partLabel } from "./part-text"
import { pathTo } from "./part-tree"
import { trackPointer } from "./track-pointer"

/** `source` is the row or the button that it is dragged from. */
type Dragged = { label: string; source?: string } & (
    | { kind: "new"; type: string }
    | { kind: "part"; mockup_id: string; part_id: string }
)
type Target = { mockup_id: string; spot: Spot }

/** The part under the pointer: the selected one when it is there, else what a click would select. */
export function partUnder(
    editor: DesignEditorStore,
    { mockup_id, content }: Mockup,
    components: readonly Mockup[],
    frame: HTMLElement,
    { clientX: x, clientY: y }: PointerEvent,
): Dragged | undefined {
    const parts = content.parts ?? {}
    const hit_id = partAt(frame, { x, y })
    if (hit_id === undefined) return undefined
    const { selected } = editor.getState()
    const selected_id = selected?.mockup_id === mockup_id ? selected.part_id : null
    const isOnSelected = selected_id !== null && pathTo(parts, hit_id).includes(selected_id)
    const part_id = isOnSelected ? selected_id : pickPart(parts, hit_id, selected_id)
    const part = parts[part_id]
    return part && { kind: "part", mockup_id, part_id, label: partLabel(part, components) }
}

/** Drags a part from the list, on the canvas or in Layers, and to each of them. */
export function dragPart(editor: DesignEditorStore, event: PointerEvent, from: Dragged | undefined) {
    if (!from || event.button !== 0 || !event.isPrimary) return
    const { label, source } = from
    let target: Target | undefined
    let hasBegun = false

    const targetAt = (
        point: Point,
    ): { target?: Target; show: Pick<ReturnType<typeof editor.getState>, "drop" | "layerDrop"> } => {
        const nowhere = { show: { drop: null, layerDrop: null } }
        const under = document.elementFromPoint(point.x, point.y)
        const moving = from.kind === "part" ? from : undefined
        const movingIn = (mockup_id: string) => (moving?.mockup_id === mockup_id ? moving.part_id : undefined)

        const frame = under?.closest<HTMLElement>("[data-frame]")
        const frame_id = frame?.dataset.frame
        if (frame && frame_id) {
            const mockup_id = frame_id.slice(0, frame_id.lastIndexOf(":"))
            if (!editor.mockupOf(mockup_id)?.content.parts) return nowhere
            const { spot, line } = dropAt(frame, editor.partsOf(mockup_id), point, movingIn(mockup_id))
            return { target: { mockup_id, spot }, show: { drop: { frame_id, line }, layerDrop: null } }
        }

        const row = under?.closest<HTMLElement>("[data-row]")
        const { row: row_id, rowMockup: mockup_id, rowPart: part_id, rowSlot: slot } = row?.dataset ?? {}
        if (!row || !row_id || !mockup_id || !editor.mockupOf(mockup_id)?.content.parts) return nowhere
        // Over itself there is no new place.
        if (part_id !== undefined && part_id === movingIn(mockup_id)) return nowhere
        const parts = editor.partsOf(mockup_id)
        const box = row.getBoundingClientRect()
        const at = slot === undefined ? rowSide(parts, part_id, (point.y - box.top) / box.height) : "inside"
        const spot = rowSpot(parts, part_id, slot, at, movingIn(mockup_id))
        return { target: { mockup_id, spot }, show: { drop: null, layerDrop: { row_id, at } } }
    }

    const stop = () => editor.set({ drag: null, drop: null, layerDrop: null })

    trackPointer(event, {
        isAfterHold: event.pointerType !== "mouse",
        onMove: (point, isDrag) => {
            if (!isDrag) return
            if (!hasBegun && from.kind === "part") editor.select({ mockup_id: from.mockup_id, part_id: from.part_id })
            hasBegun = true
            const found = targetAt(point)
            target = found.target
            editor.set({ ...found.show, hovered: null, drag: { label, source, point } })
        },
        onEnd: () => {
            stop()
            if (!target) return
            if (from.kind === "new") editor.insert(target.mockup_id, pieceOf(from.type), target.spot)
            else editor.move(from, target.mockup_id, target.spot)
            if (!document.activeElement?.closest("[data-keys=layers]")) editor.focus()
        },
        onCancel: stop,
    })
}

/** What is dragged, beside the pointer. */
export function DragLabel() {
    const drag = useEditorState((state) => state.drag)
    if (!drag) return null
    return createPortal(
        <div
            className="pointer-events-none fixed top-0 left-0 z-50 max-w-60 truncate rounded-md bg-brand px-2 py-1 text-brand-foreground text-ui shadow-high"
            style={{ transform: `translate(${drag.point.x + 12}px, ${drag.point.y + 12}px)` }}
        >
            {drag.label}
        </div>,
        document.body,
    )
}
