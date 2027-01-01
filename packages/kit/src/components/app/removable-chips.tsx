import { X } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "../../lib/utils"

export type RemovableChip = { id: string; label: string; icon?: ReactNode }

export type RemovableChipsProps = {
    "aria-label": string
    chips: readonly RemovableChip[]
    onRemove: (id: string) => void
    className?: string
}

/** A row of chips that the person can leave out one by one. Nothing shows without chips. */
export function RemovableChips({ chips, onRemove, className, "aria-label": ariaLabel }: RemovableChipsProps) {
    if (chips.length === 0) return null
    return (
        <ul aria-label={ariaLabel} className={cn("flex min-w-0 flex-wrap gap-controls-1.5", className)}>
            {chips.map(({ id, label, icon }) => (
                <li
                    key={id}
                    className="flex h-6 max-w-full items-center gap-1 rounded-md bg-band pr-1 pl-2 text-fg-secondary text-meta max-md:h-control max-md:pr-0"
                >
                    {icon && (
                        <span aria-hidden className="grid shrink-0 place-items-center [&_svg]:size-3">
                            {icon}
                        </span>
                    )}
                    <span className="truncate">{label}</span>
                    <button
                        type="button"
                        aria-label={`Leave out ${label}`}
                        onClick={() => onRemove(id)}
                        className="press-shrink grid shrink-0 place-items-center rounded-sm text-fg-tertiary hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:size-control"
                    >
                        <X className="size-3" />
                    </button>
                </li>
            ))}
        </ul>
    )
}
