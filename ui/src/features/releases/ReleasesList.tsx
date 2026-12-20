import { BlockState } from "@denrei/kit/components/app/block-state"
import { GroupBand, List, ListRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { Package } from "lucide-react"
import { RowTitleLink } from "@/features/issues"
import { formatDay } from "@/lib/dates"
import {
    formatReleaseLabel,
    RELEASE_STAGE_LABEL,
    RELEASE_STAGES,
    ReleaseStageIcon,
    type ReleaseSummary,
} from "./releases-data"

export type ReleasesListProps = {
    releases: readonly ReleaseSummary[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleasesList({ releases, isLoading, error, onRetry }: ReleasesListProps) {
    const notice = (
        <BlockState
            error={error}
            errorTitle="Could not load releases"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading releases"
            isEmpty={releases.length === 0}
            emptyIcon={<Package />}
            emptyTitle="No releases yet"
            emptyDescription="Create the first release for this project."
        />
    )
    if (error || isLoading || releases.length === 0) return notice

    return (
        <List aria-label="Releases" className="min-h-0 flex-1 overflow-auto">
            {RELEASE_STAGES.map((stage) => {
                const items = releases.filter((release) => release.stage === stage)
                if (items.length === 0) return null
                return (
                    <section key={stage} aria-label={RELEASE_STAGE_LABEL[stage]}>
                        <GroupBand
                            icon={<ReleaseStageIcon stage={stage} className="size-3.5" />}
                            label={RELEASE_STAGE_LABEL[stage]}
                        />
                        {items.map((release) => {
                            const label = formatReleaseLabel(release)
                            return (
                                <ListRow key={release.release_id} className="@max-md/panel:h-auto @max-md/panel:py-2">
                                    <div className="flex min-w-0 flex-1 @max-md/panel:flex-col @max-md/panel:items-start items-center @max-md/panel:gap-1 gap-3">
                                        <RowTitleLink link={release.link} className="w-full min-w-0 flex-1 truncate">
                                            <span title={label}>{label}</span>
                                        </RowTitleLink>
                                        <div className="flex shrink-0 items-center gap-3">
                                            <Pill icon={<ReleaseStageIcon stage={release.stage} className="size-3" />}>
                                                {RELEASE_STAGE_LABEL[release.stage]}
                                            </Pill>
                                            <span className="tabular w-24 whitespace-nowrap text-right @max-md/panel:text-left text-fg-secondary text-meta">
                                                {release.target_date ? formatDay(release.target_date) : "—"}
                                            </span>
                                        </div>
                                    </div>
                                </ListRow>
                            )
                        })}
                    </section>
                )
            })}
        </List>
    )
}
