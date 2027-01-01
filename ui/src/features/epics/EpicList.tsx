import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { List } from "@denrei/kit/components/app/list"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Layers, ListFilter, Plus } from "lucide-react"
import { useCallback, useMemo } from "react"
import { commandActions, commandIdsOf } from "@/commands"
import type { EpicData } from "@/features/issues"
import { EpicColumnsHeader } from "./EpicColumnsHeader"
import { EpicRow } from "./EpicRow"
import { EPIC_TAB_EMPTY_TITLES, type EpicOrder, type EpicsSearch, hasEpicFilters, visibleEpics } from "./epics-search"

const EPIC_ROW_COMMAND_IDS = ["new-issue", ...commandIdsOf("epic")]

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

    return (
        <BlockState
            error={error}
            errorTitle="Could not load epics"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading epics"
            empty={
                shown.length === 0 && (
                    <EpicsEmpty
                        hasEpics={epics.length > 0}
                        search={search}
                        onSearchChange={onSearchChange}
                        onCreate={onCreate}
                    />
                )
            }
        >
            <List
                aria-label="Epics"
                className="min-h-0 min-w-0 flex-1 scroll-pt-band overflow-auto @max-md/panel:scroll-pt-0 max-md:scroll-pt-0"
            >
                <EpicColumnsHeader
                    orderBy={search.orderBy ?? "target"}
                    onOrder={(order: EpicOrder) =>
                        onSearchChange({ ...search, orderBy: order === "target" ? undefined : order })
                    }
                />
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
        </BlockState>
    )
}

type EpicsEmptyProps = Pick<EpicListProps, "search" | "onSearchChange" | "onCreate"> & { hasEpics: boolean }

function EpicsEmpty({ hasEpics, search, onSearchChange, onCreate }: EpicsEmptyProps) {
    if (!hasEpics) {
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
    if (hasEpicFilters(search)) {
        return <EpicsNoMatch search={search} onSearchChange={onSearchChange} />
    }
    return (
        <EmptyState
            icon={<Layers />}
            title={EPIC_TAB_EMPTY_TITLES[search.state ?? "active"]}
            description="Other tabs show the rest of this project's epics."
        />
    )
}

export type EpicsNoMatchProps = Pick<EpicListProps, "search" | "onSearchChange">

export function EpicsNoMatch({ search, onSearchChange }: EpicsNoMatchProps) {
    return (
        <EmptyState
            icon={<ListFilter />}
            title="No epics match these filters."
            action={
                <Button
                    variant="outline"
                    onClick={() =>
                        onSearchChange({
                            ...search,
                            state: search.state === "trashed" ? search.state : undefined,
                            lead: undefined,
                        })
                    }
                >
                    Clear filters
                </Button>
            }
        />
    )
}
