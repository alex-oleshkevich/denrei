import { type CSSProperties, type FocusEvent, type KeyboardEvent, useLayoutEffect, useRef } from "react"
import type { Mockup, Part } from "../design-types"
import { useEditor } from "./editor-state"
import { type Box, boxIn, partElement } from "./measure"
import { TEXT_MAX_LENGTH } from "./OptionField"
import { optionsOf } from "./part-text"

const MIN_WIDTH_PX = 48

type TextField = HTMLInputElement | HTMLTextAreaElement

/** The text of a part as the browser drew it: only the letters, not the padding of the button around them. */
export function textNodeIn(element: Element, value: string): Text | undefined {
    if (value === "") return undefined
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.textContent === value && node.parentElement?.closest("[data-part]") === element) return node as Text
    return undefined
}

export function textRect(node: Text) {
    const range = document.createRange()
    range.selectNodeContents(node)
    return range.getBoundingClientRect()
}

function drawnText(frame: HTMLElement, part_id: string, value: string): { box: Box; style: CSSProperties } | undefined {
    const element = partElement(frame, part_id)
    if (!element) return undefined

    const node = textNodeIn(element, value)
    const { fontSize, fontWeight, lineHeight, letterSpacing, textAlign } = getComputedStyle(
        node?.parentElement ?? element,
    )
    return {
        box: boxIn(frame, node ? textRect(node) : element.getBoundingClientRect()),
        style: { fontSize, fontWeight, lineHeight, letterSpacing, textAlign: textAlign as CSSProperties["textAlign"] },
    }
}

type PartTextInput = {
    mockup_id: string
    part_id: string
    part: Part | undefined
    option: string
    components: readonly Mockup[]
    /** Takes the focus after a key. */
    onDone: (field: Element) => void
}

/** What a field for the text of a part needs, on the canvas and in Layers. It saves when a person is done. */
export function usePartText({ mockup_id, part_id, part, option, components, onDone }: PartTextInput) {
    const editor = useEditor()
    const known = part && optionsOf(part, components).find(({ name }) => name === option)?.option
    const value = String(part?.props[option] ?? known?.fallback ?? "")

    const close = (next: string) => {
        if (editor.getState().text === null) return
        editor.set({ text: null })
        if (next !== value) editor.setProps(mockup_id, part_id, { [option]: next })
    }

    return {
        "aria-label": known?.label ?? "Text",
        defaultValue: value,
        maxLength: TEXT_MAX_LENGTH,
        onBlur: (event: FocusEvent<TextField>) => close(event.target.value),
        onKeyDown: (event: KeyboardEvent<TextField>) => {
            event.stopPropagation()
            const isNewLine = event.shiftKey && known?.kind === "text" && known.isLong === true
            const isDone = event.key === "Enter" && !isNewLine
            if (event.nativeEvent.isComposing || (!isDone && event.key !== "Escape")) return
            event.preventDefault()
            const field = event.currentTarget.parentElement
            close(isDone ? event.currentTarget.value : value)
            if (field) onDone(field)
        },
    }
}

export type TextEditorProps = {
    frame: HTMLElement
    mockup: Mockup
    part_id: string
    option: string
}

/** Lies over the text of a part. */
export function TextEditor({ frame, mockup: { mockup_id, content }, part_id, option }: TextEditorProps) {
    const editor = useEditor()
    const field = useRef<HTMLTextAreaElement>(null)
    const text = usePartText({
        mockup_id,
        part_id,
        part: content.parts?.[part_id],
        option,
        components: editor.mockups(),
        onDone: editor.focus,
    })
    const { defaultValue: value } = text

    useLayoutEffect(() => {
        const textarea = field.current
        const drawn = drawnText(frame, part_id, value)
        if (!textarea || !drawn) return
        const { box, style } = drawn
        Object.assign(textarea.style, style, {
            left: `${box.x}px`,
            top: `${box.y}px`,
            minWidth: `${Math.max(box.width, MIN_WIDTH_PX)}px`,
            minHeight: `${box.height}px`,
            maxWidth: `${Math.max(frame.offsetWidth - box.x, MIN_WIDTH_PX)}px`,
        })
        textarea.focus({ preventScroll: true })
        textarea.select()
    }, [frame, part_id, value])

    return (
        <textarea
            {...text}
            ref={field}
            rows={1}
            className="nodrag nopan nowheel pointer-events-auto absolute z-20 resize-none overflow-hidden whitespace-pre-wrap break-words rounded-sm bg-popover p-0 text-fg-primary shadow-medium outline-2 outline-brand outline-offset-2 [field-sizing:content]"
        />
    )
}
