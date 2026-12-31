import { cn } from "../../lib/utils"

export type StackedBarSegment = { value: number; className: string; label: string }

export type StackedBarProps = { segments: readonly StackedBarSegment[]; className?: string }

export function StackedBar({ segments, className }: StackedBarProps) {
    return (
        <div
            role="img"
            aria-label={segments.map(({ label, value }) => `${label} ${value}`).join(", ")}
            className={cn("flex h-1.5 w-full gap-px overflow-hidden rounded-full bg-band", className)}
        >
            {segments.map(
                (segment) =>
                    segment.value > 0 && (
                        <span key={segment.label} className={segment.className} style={{ flexGrow: segment.value }} />
                    ),
            )}
        </div>
    )
}
