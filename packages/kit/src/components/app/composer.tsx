import { ArrowUp } from "lucide-react"
import { type KeyboardEvent, memo, type ReactNode, type Ref, useState } from "react"
import { Button } from "../ui/button"
import { Kbd } from "../ui/kbd"

export type ComposerProps = {
    "aria-label": string
    placeholder: string
    onSubmit: (text: string) => void
    disabled?: boolean
    hint?: ReactNode
    chips?: ReactNode
    inputRef?: Ref<HTMLTextAreaElement>
}

export const Composer = memo(function Composer({
    "aria-label": ariaLabel,
    placeholder,
    onSubmit,
    disabled,
    hint,
    chips,
    inputRef,
}: ComposerProps) {
    const [text, setText] = useState("")

    const send = () => {
        const value = text.trim()
        if (!value) return
        onSubmit(value)
        setText("")
    }

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
        event.preventDefault()
        send()
    }

    return (
        <div className="@container flex flex-col gap-1.5 rounded-card border border-line-secondary bg-panel px-3 pt-2.5 pb-2 shadow-card focus-within:ring-2 focus-within:ring-focus">
            <textarea
                ref={inputRef}
                value={text}
                rows={1}
                disabled={disabled}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                aria-label={ariaLabel}
                className="field-sizing-content max-h-40 min-h-control resize-none bg-transparent text-body text-fg-primary outline-none placeholder:text-fg-quaternary disabled:cursor-not-allowed"
            />
            <div className="flex flex-wrap items-center gap-2 text-fg-tertiary text-meta">
                {chips}
                <span className="ml-auto flex items-center gap-2">
                    <span className="flex items-center gap-1 @max-sm:hidden">
                        <Kbd>↵</Kbd> send · <Kbd>⇧ ↵</Kbd> new line
                    </span>
                    <Button
                        size="icon-sm"
                        aria-label="Send"
                        disabled={disabled || !text.trim()}
                        onClick={send}
                        className="rounded-full"
                    >
                        <ArrowUp />
                    </Button>
                </span>
            </div>
            {hint && <p className="text-fg-tertiary text-meta">{hint}</p>}
        </div>
    )
})
