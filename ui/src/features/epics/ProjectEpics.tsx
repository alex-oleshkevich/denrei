import { toast } from "@denrei/kit/components/ui/toast"
import { useCallback, useState } from "react"
import { openOverlay } from "@/commands"
import { type EpicData, useProjectEpics, useWorkspacePeople } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { DeleteEpicDialog } from "./DeleteEpicDialog"
import { EpicList, EpicsNoMatch } from "./EpicList"
import { type EpicsSearch, hasEpicFilters } from "./epics-search"
import { TrashedEpics } from "./TrashedEpics"

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not delete the epic", type: "error" })

export type ProjectEpicsProps = {
    workspace: string
    project: ProjectData
    search: EpicsSearch
    onSearchChange: (next: EpicsSearch) => void
}

export function ProjectEpics({ workspace, project, search, onSearchChange }: ProjectEpicsProps) {
    const { epics, isLoading, error, retry, deleteEpic } = useProjectEpics(workspace, project.project_id)
    const { people } = useWorkspacePeople(workspace)
    const [deleting, setDeleting] = useState<EpicData>()
    const requestDelete = useCallback((epic: EpicData) => setDeleting(epic), [])

    if (search.state === "trashed") {
        return (
            <TrashedEpics
                workspace={workspace}
                project={project}
                search={search}
                noMatch={hasEpicFilters(search) && <EpicsNoMatch search={search} onSearchChange={onSearchChange} />}
            />
        )
    }

    return (
        <>
            <EpicList
                epics={epics}
                people={people}
                workspace={workspace}
                projectKey={project.key}
                search={search}
                onSearchChange={onSearchChange}
                isLoading={isLoading}
                error={error?.message}
                onRetry={retry}
                onCreate={() => openOverlay("createEpic")}
                onDelete={requestDelete}
            />
            <DeleteEpicDialog
                open={deleting !== undefined}
                onOpenChange={(open) => !open && setDeleting(undefined)}
                onConfirm={() => {
                    if (deleting) deleteEpic(deleting.epic_id).catch(reportFailure)
                }}
            />
        </>
    )
}
