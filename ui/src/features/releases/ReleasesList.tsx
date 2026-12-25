import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ListRow, type ListRowProps, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { useStoredFlag } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { formatDay, localToday } from "@denrei/kit/lib/dates"
import { CalendarDays, ListFilter, Plus, Rocket, TriangleAlert } from "lucide-react"
import { memo, type ReactElement } from "react"
import { StatusIcon } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { type GroupedItem, GroupedRows } from "./grouped-rows"
import { RELEASE_STAGE, type ReleaseData, type ReleaseStage, releaseDate, releaseLabel } from "./release-parts"

const STAGE_ORDER: readonly ReleaseStage[] = ["in_progress", "planned", "released", "canceled"]

export type ListedRelease = ReleaseData & { link: ReactElement }

export type ReleasesListProps = {
    releases: readonly ListedRelease[]
    isTrash?: boolean
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onNew?: () => void
    onClearSearch?: () => void
    getActions: (release_id: string) => readonly RowMenuAction[]
}

export function ReleasesList({
    releases,
    isTrash,
    isLoading,
    error,
    onRetry,
    onNew,
    onClearSearch,
    getActions,
}: ReleasesListProps) {
    const [isReleasedCollapsed, toggleReleased] = useStoredFlag("denrei.releases.released-collapsed", false)
    const [isCanceledCollapsed, toggleCanceled] = useStoredFlag("denrei.releases.canceled-collapsed", false)
    const items = listItems(releases, {
        released: { collapsed: isReleasedCollapsed, onToggle: toggleReleased },
        canceled: { collapsed: isCanceledCollapsed, onToggle: toggleCanceled },
    })
    return (
        <BlockState
            error={error}
            errorTitle="Could not load releases"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading releases"
            empty={
                releases.length === 0 && <ReleasesEmpty isTrash={isTrash} onNew={onNew} onClearSearch={onClearSearch} />
            }
        >
            <GroupedRows
                label="Releases"
                items={items}
                renderRow={(release, props) => <ReleaseRow {...props} release={release} getActions={getActions} />}
            />
        </BlockState>
    )
}

type ReleasesEmptyProps = Pick<ReleasesListProps, "isTrash" | "onNew" | "onClearSearch">

function ReleasesEmpty({ isTrash, onNew, onClearSearch }: ReleasesEmptyProps) {
    if (onClearSearch) {
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No releases match"
                description="No version or name contains the search text."
                action={
                    <Button variant="outline" onClick={onClearSearch}>
                        Clear filters
                    </Button>
                }
            />
        )
    }
    if (isTrash) {
        return (
            <EmptyState
                icon={<Rocket />}
                title="No trashed releases"
                description="Deleted releases stay in the trash for 30 days."
            />
        )
    }
    return (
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

type StageToggle = { collapsed: boolean; onToggle: () => void }

function listItems(
    releases: readonly ListedRelease[],
    toggles: Partial<Record<ReleaseStage, StageToggle>>,
): GroupedItem<ListedRelease>[] {
    const byStage = new Map(STAGE_ORDER.map((stage) => [stage, [] as ListedRelease[]]))
    for (const release of releases) byStage.get(release.stage)?.push(release)

    return STAGE_ORDER.flatMap((stage): GroupedItem<ListedRelease>[] => {
        const rows = byStage.get(stage) ?? []
        if (rows.length === 0) return []
        const band = {
            type: "band" as const,
            key: `band:${stage}`,
            label: RELEASE_STAGE[stage].name,
            ...toggles[stage],
        }
        if (band.collapsed) return [band]
        return [band, ...rows.map((release) => ({ type: "row" as const, key: release.release_id, row: release }))]
    })
}

type ReleaseRowProps = Omit<ListRowProps, "children"> & {
    release: ListedRelease
    getActions: ReleasesListProps["getActions"]
}

const ReleaseRowView = memo(function ReleaseRowView({ release, getActions, ...props }: ReleaseRowProps) {
    const label = releaseLabel(release)
    const date = releaseDate(release)
    const isOpen = release.stage === "planned" || release.stage === "in_progress"
    const isOverdue = isOpen && date !== null && date.day < localToday()
    const isMobile = useIsMobile()
    if (isMobile) {
        const dateText = date && `${date.label} ${formatDay(date.day)}${isOverdue ? ", passed" : ""}`
        return (
            <TwoLineRow
                {...props}
                icon={<StatusIcon status={RELEASE_STAGE[release.stage]} />}
                title={label}
                meta={dateText || RELEASE_STAGE[release.stage].name}
                render={release.link}
                trailing={<RowMenu label={`Actions for ${label}`} getActions={() => getActions(release.release_id)} />}
            />
        )
    }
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

const ReleaseRow = withContextMenu(ReleaseRowView, ({ release, getActions }) => getActions(release.release_id))
