import { cn } from "../../lib/utils"

export type ProgressTone = "normal" | "neutral" | "warning" | "danger"

const fillClass: Record<ProgressTone, string> = {
    normal: "bg-status-completed",
    neutral: "bg-fg-tertiary",
    warning: "bg-hue-orange-solid",
    danger: "bg-error",
}

export type ProgressBarProps = {
    value: number
    max: number
    label: string
    valueText: string
    tone?: ProgressTone
    className?: string
}

export function ProgressBar({ value, max, label, valueText, tone = "normal", className }: ProgressBarProps) {
    const fraction = max > 0 ? Math.min(value / max, 1) : 0
    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuenow={value}
            aria-valuemax={max}
            aria-valuetext={valueText}
            className={cn("h-1.5 w-full overflow-hidden rounded-full bg-band", className)}
        >
            <div className={cn("h-full", fillClass[tone])} style={{ width: `${fraction * 100}%` }} />
        </div>
    )
}
