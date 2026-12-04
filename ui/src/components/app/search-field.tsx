import { Search } from "lucide-react"
import { type ComponentProps, memo } from "react"
import { cn } from "@/lib/utils"

type SearchFieldProps = Omit<ComponentProps<"input">, "value" | "onChange" | "type"> & {
    value: string
    onValueChange: (value: string) => void
    /** Accessible name; the placeholder alone does not name the input. */
    label: string
}

/** Search field: 28px, search glyph on the settings-control fill, Escape clears. Spreads input props. */
export const SearchField = memo(function SearchField({
    value,
    onValueChange,
    label,
    className,
    onKeyDown,
    ...props
}: SearchFieldProps) {
    return (
        <label
            className={cn(
                "flex h-control w-full min-w-0 items-center gap-1.5 rounded-lg bg-settings-control px-2 text-fg-tertiary text-ui focus-within:ring-2 focus-within:ring-focus",
                className,
            )}
        >
            <Search aria-hidden className="size-3.5 shrink-0" />
            <input
                {...props}
                value={value}
                aria-label={label}
                onChange={(e) => onValueChange(e.target.value)}
                onKeyDown={(e) => {
                    onKeyDown?.(e)
                    if (e.key === "Escape" && value) onValueChange("")
                }}
                className="h-full min-w-0 flex-1 bg-transparent text-fg-primary outline-none placeholder:text-fg-quaternary"
            />
        </label>
    )
})
