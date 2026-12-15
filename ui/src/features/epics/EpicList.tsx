import { EmptyState } from "@denrei/kit/components/app/chrome"
import { List } from "@denrei/kit/components/app/list"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { Layers, ListFilter, Plus, TriangleAlert } from "lucide-react"
import { useCallback, useMemo } from "react"
import { commandActions, commandIdsOf } from "@/commands"
import type { EpicData } from "@/features/issues"
import { EpicColumnsHeader } from "./EpicColumnsHeader"
import { EpicRow } from "./EpicRow"
import { EPIC_TAB_EMPTY_TITLES, type EpicOrder, type EpicsSearch, hasEpicFilters, visibleEpics } from "./epics-search"

const SKELETON_ROWS = 6
const EPIC_ROW_COMMAND_IDS = ["new-issue", ...commandIdsOf("epic")]
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

export type EpicListProps = {
    epics: readonly EpicData[]
    people: readonly PersonOption[]
    workspace: string
    projectKey: string
    isLoading?: boolean
    error?: string
    search: EpicsSearch
    onSearchChange: (next: EpicsSearch) => void
    onRetry: () => void
    onCreate: () => void
    onDelete: (epic: EpicData) => void
}

export function EpicList({
    epics,
    people,
    workspace,
    projectKey,
    isLoading,
    error,
    search,
    onSearchChange,
    onRetry,
    onCreate,
    onDelete,
}: EpicListProps) {
    const personById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])
    const shown = useMemo(() => visibleEpics(epics, search), [epics, search])
    const getActions = useCallback(
        (epic: EpicData) =>
            commandActions(EPIC_ROW_COMMAND_IDS, {
                workspace,
                epic: {
                    epic_id: epic.epic_id,
                    projectKey,
                    issuePreset: {
                        epic_id: epic.epic_id,
                        project_id: epic.project_id,
                        title: epic.title,
                        hue: epic.hue,
                    },
                    remove: () => onDelete(epic),
                },
            }),
        [workspace, projectKey, onDelete],
    )

    if (error) {
        return (
            <div role="alert" className="flex flex-1">
                <EmptyState
                    icon={<TriangleAlert />}
                    title="Could not load epics"
                    description={error}
                    action={<Button onClick={onRetry}>Retry</Button>}
                />
            </div>
        )
    }
    if (isLoading) {
        return (
            <div className="flex flex-col" role="status" aria-label="Loading epics">
                {LOADING_ROW_KEYS.map((rowKey) => (
                    <div key={rowKey} className="flex h-row items-center gap-3 px-4">
                        <Skeleton className="size-2 rounded-full" />
                        <Skeleton className="h-3 flex-1" />
                        <Skeleton className="h-3 w-16" />
                    </div>
                ))}
            </div>
        )
    }
    if (epics.length === 0) {
        return (
            <EmptyState
                icon={<Layers />}
                title="No epics yet"
                description="Create the first epic for this project."
                action={
                    <Button onClick={onCreate}>
                        <Plus /> New epic
                    </Button>
                }
            />
        )
    }
    if (shown.length === 0 && hasEpicFilters(search)) {
        return (
            <EmptyState
                icon={<ListFilter />}
                title="No epics match these filters."
                action={
                    <Button
                        variant="outline"
                        onClick={() => onSearchChange({ ...search, state: undefined, lead: undefined })}
                    >
                        Clear filters
                    </Button>
                }
            />
        )
    }
    if (shown.length === 0) {
        return (
            <EmptyState
                icon={<Layers />}
                title={EPIC_TAB_EMPTY_TITLES[search.state ?? "active"]}
                description="Other tabs show the rest of this project's epics."
            />
        )
    }

    return (
        <>
            <EpicColumnsHeader
                orderBy={search.orderBy ?? "target"}
                onOrder={(order: EpicOrder) =>
                    onSearchChange({ ...search, orderBy: order === "target" ? undefined : order })
                }
            />
            <List aria-label="Epics" className="min-h-0 flex-1 overflow-auto">
                {shown.map((epic) => (
                    <EpicRow
                        key={epic.epic_id}
                        epic={epic}
                        getActions={getActions}
                        lead={epic.lead_id ? personById.get(epic.lead_id) : undefined}
                        link={
                            <Link
                                to="/$workspace/projects/$key/epics/$epic_id"
                                params={{ workspace, key: projectKey, epic_id: epic.epic_id }}
                            />
                        }
                    />
                ))}
            </List>
        </>
    )
}
