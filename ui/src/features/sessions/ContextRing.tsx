import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { cn } from "@denrei/kit/lib/utils"
import { memo } from "react"
import type { ContextUsage } from "./sessions-data"
import { contextLevel, percentOf, type UsageLevel } from "./usage-format"

export const RING_TONE = { normal: "normal", warning: "warning", full: "danger" } as const satisfies Record<
    UsageLevel,
    string
>

export type ContextRingProps = { context: ContextUsage; className?: string }

export const ContextRing = memo(function ContextRing({ context, className }: ContextRingProps) {
    const percent = percentOf(context.used_tokens, context.window_tokens)

    return (
        <span role="img" aria-label={`Context ${percent}%`} className={cn("flex items-center gap-1.5", className)}>
            <ProgressRing
                value={context.used_tokens}
                max={context.window_tokens}
                label="Context window"
                tone={RING_TONE[contextLevel(context)]}
            />
            {percent}%
        </span>
    )
})
