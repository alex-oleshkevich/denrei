import { Plus } from "lucide-react"
import { memo, type Ref } from "react"
import { cn } from "../../lib/utils"

export type AddFieldProps = {
    label: string
    onAdd: (text: string) => void
    maxLength?: number
    className?: string
    ref?: Ref<HTMLInputElement>
}

/** A one-line field that adds on Enter and keeps focus for the next one. */
export const AddField = memo(function AddField({ label, onAdd, maxLength, className, ref }: AddFieldProps) {
    return (
        <label
            className={cn(
                "flex h-prop cursor-text items-center gap-2 rounded-lg text-fg-tertiary text-ui focus-within:bg-band hover:bg-band max-md:h-touch",
                className,
            )}
        >
            <Plus aria-hidden className="size-4 shrink-0" />
            <input
                ref={ref}
                aria-label={label}
                placeholder={label}
                maxLength={maxLength}
                onKeyDown={(event) => {
                    const field = event.currentTarget
                    if (event.key === "Escape") field.blur()
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    if (!field.value.trim()) return
                    onAdd(field.value.trim())
                    field.value = ""
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-fg-primary outline-none placeholder:text-fg-tertiary"
            />
        </label>
    )
})
