import type { ThemeMode } from "@denrei/kit/theme"
import { type MouseEvent, memo, type PointerEvent, type ReactNode, useState } from "react"
import type { Mockup } from "../design-types"
import { ScreenView } from "../ScreenView"
import { dragPart, partUnder } from "./DragParts"
import { useEditor } from "./editor-state"
import { FrameOverlay } from "./FrameOverlay"
import { contains, type Point, partAt, partElement } from "./measure"
import { pickPart } from "./part-changes"
import { optionsOf } from "./part-text"
import { textNodeIn, textRect } from "./TextEditor"

const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({ x: clientX, y: clientY })

export const frameIdOf = (mockup_id: string, width: number) => `${mockup_id}:${width}`

export type EditableScreenProps = {
    mockup: Mockup
    components: readonly Mockup[]
    width: number
    minHeight: number
    theme: ThemeMode
    /** False while the press is about the whole screen, such as one with Shift. */
    canPick: (mockup_id: string, event: MouseEvent) => boolean
    onPick: () => void
    children?: ReactNode
}

export const EditableScreen = memo(function EditableScreen({
    mockup,
    components,
    width,
    minHeight,
    theme,
    canPick,
    onPick,
    children,
}: EditableScreenProps) {
    const editor = useEditor()
    const { mockup_id, content, name } = mockup
    const { parts } = content
    const frame_id = frameIdOf(mockup_id, width)
    const [frame, setFrame] = useState<HTMLDivElement | null>(null)

    const partIdAt = (event: MouseEvent) => (frame ? partAt(frame, pointOf(event)) : undefined)
    const selectedIdHere = () => {
        const { selected } = editor.getState()
        return selected?.mockup_id === mockup_id ? selected.part_id : null
    }

    const handle = {
        click(event: MouseEvent) {
            if (!canPick(mockup_id, event)) return
            // The canvas would select the screen itself, or let it go when Ctrl is down.
            event.stopPropagation()
            const hit_id = partIdAt(event)
            const isDirect = event.metaKey || event.ctrlKey
            const part_id =
                hit_id === undefined || !parts ? null : isDirect ? hit_id : pickPart(parts, hit_id, selectedIdHere())
            editor.select({ mockup_id, part_id })
            editor.focus()
            if (part_id) onPick()
        },
        doubleClick(event: MouseEvent) {
            event.stopPropagation()
            if (!canPick(mockup_id, event)) return
            const part_id = partIdAt(event)
            const part = parts?.[part_id ?? ""]
            const element = frame && part_id ? partElement(frame, part_id) : null
            if (!part || !part_id || !element) return
            const texts = optionsOf(part, components).filter(({ option }) => option.kind === "text")
            const under = texts.find(({ name: option_name, option }) => {
                const node = textNodeIn(element, String(part.props[option_name] ?? option.fallback))
                return node && contains(textRect(node), pointOf(event))
            })
            const option = under ?? texts[0]
            if (!option) return
            editor.select({ mockup_id, part_id })
            editor.set({ text: { frame_id, part_id, option: option.name } })
        },
        pointerDown(event: PointerEvent) {
            // A finger pans the board.
            if (event.pointerType === "mouse" && frame && canPick(mockup_id, event))
                dragPart(editor, event, partUnder(editor, mockup, components, frame, event))
        },
        pointerMove(event: PointerEvent) {
            if (event.pointerType !== "mouse" || event.buttons !== 0 || !parts) return
            const hit_id = partIdAt(event)
            const part_id = hit_id === undefined ? undefined : pickPart(parts, hit_id, selectedIdHere())
            const { hovered } = editor.getState()
            if (hovered?.mockup_id === mockup_id && hovered.part_id === part_id) return
            editor.set({ hovered: part_id === undefined ? null : { mockup_id, part_id } })
        },
        contextMenu(event: MouseEvent) {
            if (!canPick(mockup_id, event)) return
            const hit_id = partIdAt(event)
            const selected_id = selectedIdHere()
            const isOnSelected = hit_id !== undefined && parts !== null && selected_id === hit_id
            if (!isOnSelected)
                editor.select({
                    mockup_id,
                    part_id: hit_id === undefined || !parts ? null : pickPart(parts, hit_id, selected_id),
                })
        },
    }

    return (
        <div className="relative shrink-0" style={{ width }}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys and the layers do the same */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the canvas around it has the keys */}
            <div
                ref={setFrame}
                data-frame={frame_id}
                onPointerDown={handle.pointerDown}
                onClick={handle.click}
                onDoubleClick={handle.doubleClick}
                onPointerMove={handle.pointerMove}
                onPointerLeave={() => editor.set({ hovered: null })}
                onContextMenu={handle.contextMenu}
                className="nodrag overflow-hidden rounded-lg bg-panel ring-1 ring-line-primary"
            >
                <ScreenView
                    content={content}
                    components={components}
                    title={name}
                    width={width}
                    minHeight={minHeight}
                    theme={theme}
                    isEditing
                />
            </div>
            {frame && <FrameOverlay frame={frame} frame_id={frame_id} mockup={mockup} components={components} />}
            {children}
        </div>
    )
})
