import { BlockState } from "@denrei/kit/components/app/block-state"
import { Pill } from "@denrei/kit/components/app/pills"
import { CalendarDays, Package } from "lucide-react"
import { formatDay } from "@/lib/dates"
import { formatReleaseLabel, RELEASE_STAGE_LABEL, ReleaseStageIcon, type ReleaseSummary } from "./releases-data"

export type ReleaseHeaderProps = {
    release: ReleaseSummary | null
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleaseHeader({ release, isLoading, error, onRetry }: ReleaseHeaderProps) {
    if (error || isLoading || !release) {
        return (
            <BlockState
                error={error}
                errorTitle="Could not load release"
                onRetry={onRetry}
                isLoading={isLoading}
                loadingLabel="Loading release header"
                isEmpty={!release}
                emptyIcon={<Package />}
                emptyTitle="Release not found"
            />
        )
    }

    const label = formatReleaseLabel(release)
    return (
        <header className="flex flex-col gap-2">
            <h1 className="wrap-anywhere min-w-0 font-semibold text-doc-title text-fg-primary">{label}</h1>
            <div className="flex flex-wrap items-center gap-3 text-fg-secondary text-meta">
                <Pill icon={<ReleaseStageIcon stage={release.stage} className="size-3" />}>
                    {RELEASE_STAGE_LABEL[release.stage]}
                </Pill>
                {release.target_date && (
                    <span className="tabular inline-flex items-center gap-1.5">
                        <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                        <span>Target {formatDay(release.target_date)}</span>
                    </span>
                )}
                {release.released_on && (
                    <span className="tabular inline-flex items-center gap-1.5">
                        <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                        <span>Released {formatDay(release.released_on)}</span>
                    </span>
                )}
            </div>
        </header>
    )
}
