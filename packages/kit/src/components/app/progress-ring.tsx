import { memo } from "react"
import { cn } from "../../lib/utils"

const RING_RADIUS = 5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export type ProgressRingProps = { value: number; max: number; label: string; className?: string }

export const ProgressRing = memo(function ProgressRing({ value, max, label, className }: ProgressRingProps) {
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
                    className={fraction === 1 ? "stroke-status-completed" : "stroke-brand"}
                />
            )}
        </svg>
    )
})
