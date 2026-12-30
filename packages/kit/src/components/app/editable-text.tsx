import { type ComponentProps, memo, type Ref, useImperativeHandle } from "react"
import { useSavedText } from "../../lib/use-saved-text"
import { cn } from "../../lib/utils"

export type EditableTextProps = Omit<
    ComponentProps<"textarea">,
    "value" | "defaultValue" | "onChange" | "aria-label" | "ref"
> & {
    "aria-label": string
    value: string
    onSave: (text: string) => void
    /** Enter and Escape leave the field; the caller says where focus goes. */
    onDone?: (field: HTMLTextAreaElement) => void
    ref?: Ref<HTMLTextAreaElement>
}

/** Plain text edited in place. Blur and Enter save, Escape and an empty field bring the saved text back. */
export const EditableText = memo(function EditableText({
    value,
    onSave,
    onDone,
    onBlur,
    className,
    ref,
    ...props
}: EditableTextProps) {
    const field = useSavedText(value)
    useImperativeHandle(ref, () => field.current as HTMLTextAreaElement)

    return (
        <textarea
            ref={field}
            rows={1}
            defaultValue={value}
            onBlur={(event) => {
                const text = event.target.value.replace(/\s+/g, " ").trim()
                event.target.value = text || value
                if (text && text !== value) onSave(text)
                onBlur?.(event)
            }}
            onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return
                event.preventDefault()
                event.stopPropagation()
                if (event.key === "Escape") event.currentTarget.value = value
                event.currentTarget.blur()
                onDone?.(event.currentTarget)
            }}
            className={cn(
                "field-sizing-content wrap-anywhere min-w-0 resize-none overflow-hidden rounded-md bg-transparent text-fg-primary outline-none hover:bg-band focus-visible:bg-band focus-visible:ring-2 focus-visible:ring-focus",
                className,
            )}
            {...props}
        />
    )
})
