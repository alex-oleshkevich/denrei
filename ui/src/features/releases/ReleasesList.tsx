import { BlockState } from "@denrei/kit/components/app/block-state"
import { GroupBand, List, ListRow } from "@denrei/kit/components/app/list"
import { CalendarDays, Rocket } from "lucide-react"
import type { ReactElement } from "react"
import { RowTitleLink } from "@/features/issues"
import { formatDay } from "@/lib/dates"
import {
    RELEASE_STAGE_LABEL,
    type ReleaseData,
    type ReleaseStage,
    ReleaseStageIcon,
    releaseLabel,
} from "./release-parts"

const STAGE_ORDER: readonly ReleaseStage[] = ["in_progress", "planned", "released", "canceled"]

export type ListedRelease = ReleaseData & { link: ReactElement }

export type ReleasesListProps = {
    releases: readonly ListedRelease[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
}

export function ReleasesList({ releases, isLoading, error, onRetry }: ReleasesListProps) {
    if (error || isLoading || releases.length === 0) {
        return (
            <BlockState
                error={error}
                errorTitle="Could not load releases"
                onRetry={onRetry}
                isLoading={isLoading}
                loadingLabel="Loading releases"
                isEmpty
                emptyIcon={<Rocket />}
                emptyTitle="No releases yet"
                emptyDescription="Create a release to plan what ships and when."
            />
        )
    }

    return (
        <List aria-label="Releases" className="min-h-0 flex-1 overflow-auto">
            {STAGE_ORDER.map((stage) => {
                const rows = releases.filter((release) => release.stage === stage)
                if (rows.length === 0) return null
                return (
                    <section key={stage} aria-label={RELEASE_STAGE_LABEL[stage]}>
                        <GroupBand label={RELEASE_STAGE_LABEL[stage]} />
                        {rows.map((release) => (
                            <ReleaseRow key={release.release_id} release={release} />
                        ))}
                    </section>
                )
            })}
        </List>
    )
}

function ReleaseRow({ release }: { release: ListedRelease }) {
    const label = releaseLabel(release)
    return (
        <ListRow>
            <ReleaseStageIcon stage={release.stage} />
            <RowTitleLink link={release.link} className="flex-1 truncate">
                <span title={label}>{label}</span>
            </RowTitleLink>
            {release.target_date && (
                <span className="tabular flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-meta">
                    <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                    <span className="sr-only">Target date: </span>
                    {formatDay(release.target_date)}
                </span>
            )}
        </ListRow>
    )
}
