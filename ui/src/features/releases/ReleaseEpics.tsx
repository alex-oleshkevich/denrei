import { HueDot, Pill } from "@denrei/kit/components/app/pills"
import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { Layers, TriangleAlert } from "lucide-react"
import { useId } from "react"
import { EPIC_STATE_LABEL, EpicStateIcon, RowTitleLink } from "@/features/issues"
import { BlockState, type ReleaseEpicItem } from "./releases-data"

export type ReleaseEpicsProps = {
    epics: readonly ReleaseEpicItem[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleaseEpics({ epics, isLoading, error, onRetry }: ReleaseEpicsProps) {
    const headingId = useId()
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h2 id={headingId} className="font-medium text-fg-tertiary text-ui">
                Epics
            </h2>
            {error || isLoading || epics.length === 0 ? (
                <BlockState
                    error={error}
                    errorTitle="Could not load epics"
                    onRetry={onRetry}
                    isLoading={isLoading}
                    loadingLabel="Loading epics"
                    isEmpty={epics.length === 0}
                    emptyIcon={<Layers />}
                    emptyTitle="No epics in this release"
                />
            ) : (
                <ul className="flex flex-col divide-y divide-line-primary rounded-lg border border-line-primary">
                    {epics.map((epic) => {
                        const percent =
                            epic.counted_issues > 0
                                ? Math.round((epic.completed_issues / epic.counted_issues) * 100)
                                : 0
                        return (
                            <li key={epic.epic_id} className="relative flex flex-col gap-1.5 px-4 py-3">
                                <div className="flex flex-wrap items-center gap-2">
                                    <HueDot hue={epic.hue} />
                                    <RowTitleLink link={epic.link} className="wrap-anywhere min-w-0 flex-1">
                                        {epic.title}
                                    </RowTitleLink>
                                    <div className="flex shrink-0 items-center gap-3">
                                        <Pill icon={<EpicStateIcon state={epic.state} className="size-3" />}>
                                            {EPIC_STATE_LABEL[epic.state]}
                                        </Pill>
                                        <span className="flex items-center gap-1.5">
                                            <ProgressRing
                                                value={epic.completed_issues}
                                                max={epic.counted_issues}
                                                label={`Progress of ${epic.title}: ${epic.completed_issues} of ${epic.counted_issues} issues completed`}
                                            />
                                            <span className="tabular text-fg-secondary text-meta">{percent}%</span>
                                        </span>
                                    </div>
                                </div>
                                {epic.outside_open_issues.length > 0 && (
                                    <div className="relative z-[1] flex items-start gap-2 pl-4 text-fg-secondary text-meta">
                                        <TriangleAlert
                                            aria-hidden
                                            className="mt-0.5 size-3.5 shrink-0 text-hue-amber-solid"
                                        />
                                        <span className="wrap-anywhere min-w-0">
                                            Open outside this release:{" "}
                                            {epic.outside_open_issues.map((issue, index) => (
                                                <span key={issue.issue_id}>
                                                    {index > 0 && ", "}
                                                    <span className="tabular text-fg-tertiary">{issue.key}</span>{" "}
                                                    {issue.title}
                                                </span>
                                            ))}
                                        </span>
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}
        </section>
    )
}
