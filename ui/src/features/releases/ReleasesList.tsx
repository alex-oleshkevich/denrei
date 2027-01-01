import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ListHeader, ListRow, type ListRowProps, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { ProgressPercent } from "@denrei/kit/components/app/progress-ring"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { formatShortDay, localToday } from "@denrei/kit/lib/dates"
import { cn } from "@denrei/kit/lib/utils"
import { ArrowDown, ArrowUp, ListFilter, Plus, Rocket, TriangleAlert } from "lucide-react"
import { memo, type ReactElement, useMemo } from "react"
import { DeliveryStatusIcon } from "@/features/apps/DeliveryStatusIcon"
import { StatusIcon } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { formatDate } from "@/lib/dates"
import { type GroupedItem, GroupedRows } from "./grouped-rows"
import { isOpenRelease, releaseLabel } from "./release-parts"
import type { ReleaseAppRecord, ReleaseView } from "./releases-data"
import { RELEASE_ORDER_ITEMS, type ReleaseOrder, type ReleasesSearch, releaseDay } from "./releases-search"

const column = { status: "w-28", apps: "w-48", date: "w-24", progress: "w-20" } as const
const emptyTitles = {
    active: "No active releases",
    released: "Nothing released yet",
    canceled: "No canceled releases",
    trashed: "No trashed releases",
    all: "No releases to show",
} as const

export type ListedRelease = ReleaseView & {
    link: ReactElement
    listedApps: readonly (ReleaseAppRecord & { name: string })[]
}

export type ReleasesListProps = {
    releases: readonly ListedRelease[]
    search: ReleasesSearch
    hasReleases: boolean
    isLoading?: boolean
    error?: string
    onRetry: () => void
    onSearchChange: (next: ReleasesSearch) => void
    onNew: () => void
    onClearFilters?: () => void
    onRestore: (release: ListedRelease) => void
    getActions: (release: ListedRelease) => readonly RowMenuAction[]
}

export function ReleasesList({
    releases,
    search,
    hasReleases,
    isLoading,
    error,
    onRetry,
    onSearchChange,
    onNew,
    onClearFilters,
    onRestore,
    getActions,
}: ReleasesListProps) {
    const items = useMemo(
        () => releases.map((row): GroupedItem<ListedRelease> => ({ type: "row", key: row.release_id, row })),
        [releases],
    )
    return (
        <BlockState
            error={error}
            errorTitle="Could not load releases"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading releases"
            empty={
                releases.length === 0 && (
                    <ReleasesEmpty
                        search={search}
                        hasReleases={hasReleases}
                        onNew={onNew}
                        onClearFilters={onClearFilters}
                    />
                )
            }
        >
            {search.state !== "trashed" && <ReleaseColumns search={search} onSearchChange={onSearchChange} />}
            <GroupedRows
                label="Releases"
                items={items}
                renderRow={(release, props) => (
                    <ReleaseRow {...props} release={release} getActions={getActions} onRestore={onRestore} />
                )}
            />
        </BlockState>
    )
}

type ReleasesEmptyProps = Pick<ReleasesListProps, "search" | "hasReleases" | "onNew" | "onClearFilters">

function ReleasesEmpty({ search, hasReleases, onNew, onClearFilters }: ReleasesEmptyProps) {
    if (!hasReleases && search.state !== "trashed") {
        return (
            <EmptyState
                icon={<Rocket />}
                title="No releases yet"
                description="Create a release to plan what ships and when."
                action={
                    <Button onClick={onNew}>
                        <Plus /> New release
                    </Button>
                }
            />
        )
    }
    if (onClearFilters) {
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No releases match"
                description="Try another search or clear the filters."
                action={
                    <Button variant="outline" onClick={onClearFilters}>
                        Clear filters
                    </Button>
                }
            />
        )
    }
    return (
        <EmptyState
            icon={<Rocket />}
            title={emptyTitles[search.state ?? "active"]}
            description={
                search.state === "trashed"
                    ? "Deleted releases stay in the trash for 30 days."
                    : "Other tabs show the rest of this project's releases."
            }
        />
    )
}

type ReleaseColumnsProps = Pick<ReleasesListProps, "search" | "onSearchChange">

function ReleaseColumns({ search, onSearchChange }: ReleaseColumnsProps) {
    const current = search.orderBy ?? "date"
    const ascending = current === "name" || current === "status" || (current === "date" && !search.state)
    const Direction = ascending ? ArrowUp : ArrowDown
    const sortable = (order: ReleaseOrder, className: string) => (
        <button
            type="button"
            aria-pressed={order === current}
            onClick={() => onSearchChange({ ...search, orderBy: order === "date" ? undefined : order })}
            className={cn(
                "press-shrink flex items-center gap-1 whitespace-nowrap rounded-md hover:text-fg-secondary",
                order === current && "text-fg-secondary",
                className,
            )}
        >
            {RELEASE_ORDER_ITEMS.find(({ value }) => value === order)?.label}
            {order === current && <Direction aria-hidden className="size-3" />}
        </button>
    )
    return (
        <ListHeader className="shrink-0 border-line-primary border-b">
            {sortable("name", "mr-auto")}
            {sortable("status", column.status)}
            <RowColumn priority={3}>
                <span className={column.apps}>Apps</span>
            </RowColumn>
            {sortable("date", column.date)}
            <RowColumn priority={1}>{sortable("progress", column.progress)}</RowColumn>
        </ListHeader>
    )
}

type ReleaseRowProps = Omit<ListRowProps, "children"> &
    Pick<ReleasesListProps, "getActions" | "onRestore"> & { release: ListedRelease }

const ReleaseRowView = memo(function ReleaseRowView({ release, getActions, onRestore, ...props }: ReleaseRowProps) {
    const label = releaseLabel(release)
    const isMobile = useIsMobile()
    const day = releaseDay(release)
    const overdue = isOpenRelease(release) && day !== null && day < localToday()
    const date = (
        <>
            {day ? formatShortDay(day) : "—"}
            {overdue && (
                <TriangleAlert role="img" aria-label="Target date passed" className="size-3.5 text-hue-amber-solid" />
            )}
        </>
    )
    const deleted = release.deleted_at ? `Deleted ${formatDate(release.deleted_at)}` : null
    const restore = deleted && (
        <Button
            variant="ghost"
            size="sm"
            aria-label={`Restore ${label}`}
            className="relative z-[1]"
            onClick={() => onRestore(release)}
        >
            Restore
        </Button>
    )
    if (isMobile) {
        return (
            <TwoLineRow
                {...props}
                icon={<StatusIcon status={release.status} />}
                title={label}
                meta={deleted ?? <span className="flex items-center gap-1.5">{date}</span>}
                render={release.link}
                trailing={restore || <RowMenu label={`Actions for ${label}`} getActions={() => getActions(release)} />}
            />
        )
    }
    if (deleted) {
        return (
            <ListRow {...props}>
                <RowTitleLink link={release.link} title={label} className="flex-1 truncate text-fg-tertiary">
                    {label}
                </RowTitleLink>
                <span className="shrink-0 text-fg-tertiary text-meta">{deleted}</span>
                {restore}
            </ListRow>
        )
    }
    return (
        <ListRow {...props}>
            <RowTitleLink link={release.link} title={label} className="flex-1 truncate">
                {label}
            </RowTitleLink>
            <span className={cn("flex shrink-0", column.status)}>
                <Pill
                    title={release.status.name}
                    className="min-w-0 max-w-full"
                    icon={
                        <span aria-hidden className="flex">
                            <StatusIcon status={release.status} />
                        </span>
                    }
                >
                    <span className="truncate">{release.status.name}</span>
                </Pill>
            </span>
            <RowColumn priority={3}>
                <span className={cn("shrink-0 truncate text-fg-secondary text-meta", column.apps)}>
                    {release.listedApps.map(({ app_id, name, delivery_category, delivery_status_id }, index) => (
                        <span key={app_id}>
                            {index > 0 && ", "}
                            {delivery_category === "failed" && (
                                <DeliveryStatusIcon
                                    status={{
                                        delivery_status_id,
                                        category: delivery_category,
                                        name: "Delivery failed",
                                    }}
                                    className="mr-1 inline align-[-2px]"
                                />
                            )}
                            {name}
                        </span>
                    ))}
                </span>
            </RowColumn>
            <span
                className={cn(
                    "tabular flex shrink-0 items-center gap-1.5 whitespace-nowrap text-fg-secondary text-meta",
                    column.date,
                )}
            >
                {date}
            </span>
            <RowColumn priority={1}>
                <ProgressPercent
                    value={release.completed_issues}
                    max={release.counted_issues}
                    label={`Progress of ${label}: ${release.completed_issues} of ${release.counted_issues} issues completed`}
                    className={column.progress}
                />
            </RowColumn>
        </ListRow>
    )
})

const ReleaseRow = withContextMenu(ReleaseRowView, ({ release, getActions }) => getActions(release))
