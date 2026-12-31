import { cn } from "../../lib/utils"

export type StackedBarSegment = { value: number; className: string; label: string }

export type StackedBarProps = {
    segments: readonly StackedBarSegment[]
    /** The accessible name when every value is 0. */
    emptyLabel: string
    className?: string
}

export function StackedBar({ segments, emptyLabel, className }: StackedBarProps) {
    const filled = segments.filter(({ value }) => value > 0)

    return (
        <div
            role="img"
            aria-label={filled.map(({ label, value }) => `${label} ${value}`).join(", ") || emptyLabel}
            className={cn("flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-band", className)}
        >
            {filled.map(({ label, value, className: segmentClass }) => (
                <span key={label} className={segmentClass} style={{ flexGrow: value }} />
            ))}
        </div>
    )
}
