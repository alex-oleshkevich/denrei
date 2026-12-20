import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ListRow, type ListRowProps } from "@denrei/kit/components/app/list"
import { Button } from "@denrei/kit/components/ui/button"
import { formatDay, localToday } from "@denrei/kit/lib/dates"
import { CalendarDays, Plus, Rocket, TriangleAlert } from "lucide-react"
import { memo, type ReactElement, useMemo } from "react"
import { RowTitleLink, StatusIcon } from "@/features/issues"
import { type GroupedItem, GroupedRows } from "./grouped-rows"
import { RELEASE_STAGE, type ReleaseData, type ReleaseStage, releaseDate, releaseLabel } from "./release-parts"

const STAGE_ORDER: readonly ReleaseStage[] = ["in_progress", "planned", "released", "canceled"]

export type ListedRelease = ReleaseData & { link: ReactElement }

export type ReleasesListProps = {
    releases: readonly ListedRelease[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onNew?: () => void
}

export function ReleasesList({ releases, isLoading, error, onRetry, onNew }: ReleasesListProps) {
    const items = useMemo(() => listItems(releases), [releases])
    return (
        <BlockState
            error={error}
            errorTitle="Could not load releases"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading releases"
            empty={
                releases.length === 0 && (
                    <EmptyState
                        icon={<Rocket />}
                        title="No releases yet"
                        description="Create a release to plan what ships and when."
                        action={
                            onNew && (
                                <Button onClick={onNew}>
                                    <Plus /> New release
                                </Button>
                            )
                        }
                    />
                )
            }
        >
            <GroupedRows
                label="Releases"
                items={items}
                renderRow={(release, props) => <ReleaseRow {...props} release={release} />}
            />
        </BlockState>
    )
}

function listItems(releases: readonly ListedRelease[]): GroupedItem<ListedRelease>[] {
    const byStage = new Map(STAGE_ORDER.map((stage) => [stage, [] as ListedRelease[]]))
    for (const release of releases) byStage.get(release.stage)?.push(release)

    return STAGE_ORDER.flatMap((stage): GroupedItem<ListedRelease>[] => {
        const rows = byStage.get(stage) ?? []
        if (rows.length === 0) return []
        return [
            { type: "band", key: `band:${stage}`, label: RELEASE_STAGE[stage].name },
            ...rows.map((release) => ({ type: "row" as const, key: release.release_id, row: release })),
        ]
    })
}

type ReleaseRowProps = Omit<ListRowProps, "children"> & { release: ListedRelease }

const ReleaseRow = memo(function ReleaseRow({ release, ...props }: ReleaseRowProps) {
    const label = releaseLabel(release)
    const date = releaseDate(release)
    const isOpen = release.stage === "planned" || release.stage === "in_progress"
    const isOverdue = isOpen && date !== null && date.day < localToday()
    return (
        <ListRow {...props}>
            <StatusIcon status={RELEASE_STAGE[release.stage]} />
            <RowTitleLink link={release.link} title={label} className="flex-1 truncate">
                {label}
            </RowTitleLink>
            {date && (
                <span className="tabular flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-meta">
                    {isOverdue ? (
                        <TriangleAlert aria-hidden className="size-3.5 text-hue-amber-solid" />
                    ) : (
                        <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                    )}
                    <span className="sr-only">
                        {date.label}
                        {isOverdue && ", passed"}{" "}
                    </span>
                    {formatDay(date.day)}
                </span>
            )}
        </ListRow>
    )
})
