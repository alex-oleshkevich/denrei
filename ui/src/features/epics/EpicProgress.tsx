import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import type { EpicData } from "@/features/issues"

export type EpicProgressProps = { epic: EpicData; className?: string }

export function EpicProgress({ epic, className }: EpicProgressProps) {
    const { title, counted_issues, completed_issues } = epic
    return (
        <ProgressBar
            value={completed_issues}
            max={counted_issues}
            label={`Progress of ${title}`}
            valueText={
                counted_issues > 0
                    ? `${completed_issues} of ${counted_issues} issues completed`
                    : "No issues count toward progress"
            }
            className={className}
        />
    )
}
