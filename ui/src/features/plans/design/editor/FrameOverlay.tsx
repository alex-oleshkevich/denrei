import { cn } from "@denrei/kit/lib/utils"
import { useViewportStore } from "@xyflow/react"
import { useLayoutEffect, useState } from "react"
import type { Mockup } from "../design-types"
import { useEditorState } from "./editor-state"
import { type Box, partBox, partElement } from "./measure"
import { typeName } from "./part-text"
import { TextEditor } from "./TextEditor"

const LINE_PX = 1.5
const DROP_LINE_PX = 3
const NAME_HEIGHT_PX = 20

export const zoomOf = (state: { transform: [number, number, number] }) => state.transform[2]

const isSameBox = (a: Box | undefined, b: Box | undefined) =>
    a === b || (a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)

/** The place of a part on the screen, measured again whenever the drawing changes. */
function usePartBox(frame: HTMLElement, part_id: string | null, drawing: readonly unknown[]) {
    const [box, setBox] = useState<Box>()

    useLayoutEffect(() => {
        if (part_id === null) return setBox(undefined)
        const measure = () =>
            setBox((before) => {
                const now = partBox(frame, part_id)
                return isSameBox(before, now) ? before : now
            })
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(frame)
        const element = partElement(frame, part_id)
        if (element) observer.observe(element)
        return () => observer.disconnect()
    }, [frame, part_id, ...drawing])

    return box
}

type OutlineProps = { box: Box; name: string; isSelected: boolean }

function Outline({ box, name, isSelected }: OutlineProps) {
    const zoom = useViewportStore(zoomOf)
    const isNameInside = box.y * zoom < NAME_HEIGHT_PX

    return (
        <div
            className={cn("absolute outline-brand", isSelected ? "outline-solid" : "outline-dashed")}
            style={{ left: box.x, top: box.y, width: box.width, height: box.height, outlineWidth: LINE_PX / zoom }}
        >
            <span
                className={cn(
                    "absolute left-0 origin-bottom-left whitespace-nowrap rounded-sm bg-brand px-1.5 text-brand-foreground text-meta",
                    isNameInside ? "top-full origin-top-left" : "bottom-full",
                )}
                style={{ transform: `scale(${1 / zoom})` }}
            >
                {name}
            </span>
        </div>
    )
}

type DropLineProps = { line: Box }

function DropLine({ line }: DropLineProps) {
    const zoom = useViewportStore(zoomOf)
    const thickness = DROP_LINE_PX / zoom
    const isArea = line.width > 0 && line.height > 0
    return (
        <div
            className={cn("absolute", isArea ? "bg-brand/15 outline-2 outline-brand" : "rounded-full bg-brand")}
            style={{
                left: line.width > 0 ? line.x : line.x - thickness / 2,
                top: line.height > 0 ? line.y : line.y - thickness / 2,
                width: line.width || thickness,
                height: line.height || thickness,
            }}
        />
    )
}

export type FrameOverlayProps = {
    frame: HTMLElement
    frame_id: string
    mockup: Mockup
    components: readonly Mockup[]
}

/** Outlines, names and the drop line, drawn over a screen so that nothing in it moves. */
export function FrameOverlay({ frame, frame_id, mockup, components }: FrameOverlayProps) {
    const { mockup_id, content } = mockup
    const selected_id = useEditorState(({ selected }) => (selected?.mockup_id === mockup_id ? selected.part_id : null))
    const hovered_id = useEditorState(({ hovered }) => (hovered?.mockup_id === mockup_id ? hovered.part_id : null))
    const line = useEditorState(({ drop }) => (drop?.frame_id === frame_id ? drop.line : null))
    const text = useEditorState(({ text }) => (text?.frame_id === frame_id ? text : null))
    const drawing = [content, components]
    const selectedBox = usePartBox(frame, selected_id, drawing)
    const hoveredBox = usePartBox(frame, hovered_id === selected_id ? null : hovered_id, drawing)
    const nameOf = (part_id: string | null) => typeName(content.parts?.[part_id ?? ""]?.type ?? "", components)

    return (
        <div className="pointer-events-none absolute inset-0">
            {hoveredBox && !line && !text && <Outline box={hoveredBox} name={nameOf(hovered_id)} isSelected={false} />}
            {selectedBox && !text && <Outline box={selectedBox} name={nameOf(selected_id)} isSelected />}
            {line && <DropLine line={line} />}
            {text && (
                <TextEditor
                    key={`${text.part_id}.${text.option}`}
                    frame={frame}
                    mockup={mockup}
                    part_id={text.part_id}
                    option={text.option}
                />
            )}
        </div>
    )
}
