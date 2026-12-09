import { useNavigate } from "@tanstack/react-router"
import { useProjectEpics, useWorkspacePeople } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { EpicList } from "./EpicList"
import type { EpicsSearch } from "./epics-search"
import { NewEpicDialog } from "./NewEpicDialog"

export type ProjectEpicsProps = {
    workspace: string
    project: ProjectData
    search: EpicsSearch
    onSearchChange: (next: EpicsSearch) => void
    isCreating: boolean
    onCreatingChange: (open: boolean) => void
}

export function ProjectEpics({
    workspace,
    project,
    search,
    onSearchChange,
    isCreating,
    onCreatingChange,
}: ProjectEpicsProps) {
    const navigate = useNavigate()
    const { epics, isLoading, error, retry, createEpic } = useProjectEpics(workspace, project.project_id)
    const { people, assignable } = useWorkspacePeople(workspace)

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
                onCreate={() => onCreatingChange(true)}
            />
            <NewEpicDialog
                open={isCreating}
                onOpenChange={onCreatingChange}
                projectName={project.name}
                assignable={assignable}
                onCreate={createEpic}
                onOpenEpic={(epic_id) =>
                    navigate({
                        to: "/$workspace/projects/$key/epics/$epic_id",
                        params: { workspace, key: project.key, epic_id },
                    })
                }
            />
        </>
    )
}
