import { cn } from "../../lib/utils"

export type ProgressBarProps = { value: number; max: number; label: string; valueText: string; className?: string }

export function ProgressBar({ value, max, label, valueText, className }: ProgressBarProps) {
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
            <div className="h-full bg-status-completed" style={{ width: `${fraction * 100}%` }} />
        </div>
    )
}
