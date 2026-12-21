import { memo } from "react"
import { cn } from "../../lib/utils"

const RING_RADIUS = 5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const toneStroke = { warning: "stroke-hue-orange-solid", danger: "stroke-error" }

export type ProgressRingProps = {
    value: number
    max: number
    label: string
    tone?: "normal" | "warning" | "danger"
    className?: string
}

export const ProgressRing = memo(function ProgressRing({
    value,
    max,
    label,
    tone = "normal",
    className,
}: ProgressRingProps) {
    const fraction = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0
    return (
        <svg viewBox="0 0 14 14" role="img" aria-label={label} className={cn("size-3 shrink-0 -rotate-90", className)}>
            <circle cx="7" cy="7" r={RING_RADIUS} fill="none" strokeWidth="2" className="stroke-line-secondary" />
            {fraction > 0 && (
                <circle
                    cx="7"
                    cy="7"
                    r={RING_RADIUS}
                    fill="none"
                    strokeWidth="2"
                    strokeDasharray={`${RING_CIRCUMFERENCE * fraction} ${RING_CIRCUMFERENCE}`}
                    strokeLinecap="round"
                    className={
                        tone === "normal"
                            ? fraction === 1
                                ? "stroke-status-completed"
                                : "stroke-brand"
                            : toneStroke[tone]
                    }
                />
            )}
        </svg>
    )
})

const PERCENT = 100

export type ProgressPercentProps = Omit<ProgressRingProps, "tone">

/** A progress ring beside its rounded percent. */
export const ProgressPercent = memo(function ProgressPercent({ value, max, label, className }: ProgressPercentProps) {
    const percent = max > 0 ? Math.round((value / max) * PERCENT) : 0
    return (
        <span className={cn("flex shrink-0 items-center gap-1.5", className)}>
            <ProgressRing value={value} max={max} label={label} />
            <span className="tabular min-w-[4ch] text-right text-fg-secondary text-meta">{percent}%</span>
        </span>
    )
})
