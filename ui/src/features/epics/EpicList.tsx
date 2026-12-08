import { EmptyState } from "@denrei/kit/components/app/chrome"
import { List } from "@denrei/kit/components/app/list"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { Layers, TriangleAlert } from "lucide-react"
import { useMemo } from "react"
import type { EpicData } from "@/features/issues"
import { EpicRow } from "./EpicRow"

const SKELETON_ROWS = 6
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

export type EpicListProps = {
    epics: readonly EpicData[]
    people: readonly PersonOption[]
    workspace: string
    projectKey: string
    isLoading?: boolean
    error?: string
    onRetry: () => void
}

export function EpicList({ epics, people, workspace, projectKey, isLoading, error, onRetry }: EpicListProps) {
    const personById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])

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
    if (epics.length === 0) return <EmptyState icon={<Layers />} title="No epics yet" />

    return (
        <List aria-label="Epics" className="min-h-0 flex-1 overflow-auto">
            {epics.map((epic) => (
                <EpicRow
                    key={epic.epic_id}
                    epic={epic}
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
    )
}
