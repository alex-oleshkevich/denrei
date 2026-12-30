import { cn } from "@denrei/kit/lib/utils"
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react"
import { useBoard, useBoardUi } from "../board-ui"

const MAX_LENGTH = 2000

export type InlineTextProps = {
    id: string
    text: string
    /** Names the field for a screen reader. */
    label: string
    placeholder?: string
    maxLength?: number
    /** Tab saves the text and adds a connected step. */
    addsSteps?: boolean
    className?: string
    /** Shown in place of the text while there is none. */
    emptyText?: string
}

/** The text of an item, and the field that takes its place while a person edits it. */
export function InlineText({ id, text, label, emptyText, className, ...field }: InlineTextProps) {
    const isEditing = useBoardUi((ui) => ui.editingId === id)
    if (isEditing) return <TextField id={id} text={text} label={label} className={className} {...field} />
    return (
        <span className={cn("wrap-anywhere whitespace-pre-wrap", !text && "text-fg-tertiary", className)}>
            {text || emptyText}
        </span>
    )
}

function TextField({
    id,
    text,
    label,
    placeholder,
    maxLength = MAX_LENGTH,
    addsSteps,
    className,
}: Omit<InlineTextProps, "emptyText">) {
    const board = useBoard()
    const isCanceled = useRef(false)
    const [before] = useState(text)
    /** What is not saved yet. */
    const typed = useRef<string>(undefined)
    useEffect(() => board.revealText(id), [board, id])

    const commit = useCallback(
        (value: string) => {
            typed.current = undefined
            board.commitText(id, value, before)
        },
        [board, id, before],
    )
    useEffect(
        () => () => {
            // The browser tells nobody that the field went away with its page or its tab.
            if (typed.current !== undefined) commit(typed.current)
        },
        [commit],
    )

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        // The keys of the board would act on the item that is being edited.
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        const isAddKey = addsSteps && event.key === "Tab"
        if (event.key !== "Escape" && !isAddKey && !(event.key === "Enter" && !event.shiftKey)) return

        event.preventDefault()
        isCanceled.current = event.key === "Escape"
        event.currentTarget.blur()
        if (isAddKey) board.addConnectedStep(id, event.shiftKey ? "bottom" : "right")
        else board.focus(id)
    }

    return (
        <textarea
            // biome-ignore lint/a11y/noAutofocus: a person opened this field to type in it
            autoFocus
            aria-label={label}
            defaultValue={text}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={1}
            onFocus={(event) => event.currentTarget.select()}
            onChange={({ currentTarget: { value } }) => {
                typed.current = value === before ? undefined : value
                if (board.ui.get().isTextChanged !== (value !== before))
                    board.ui.set({ isTextChanged: value !== before })
            }}
            onBlur={(event) => commit(isCanceled.current ? before : event.currentTarget.value)}
            onKeyDown={onKeyDown}
            className={cn(
                "nodrag nopan nowheel field-sizing-content block w-full resize-none bg-transparent outline-none placeholder:text-fg-tertiary",
                className,
            )}
        />
    )
}
