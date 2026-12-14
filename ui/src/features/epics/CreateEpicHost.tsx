import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { closeOverlay, useOverlayRequest } from "@/commands"
import { useProjectEpics, useWorkspacePeople } from "@/features/issues"
import type { ProjectData } from "@/features/projects"
import { NewEpicDialog } from "./NewEpicDialog"

export type CreateEpicHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
}

export function CreateEpicHost({ workspace, projects, routeProjectKey }: CreateEpicHostProps) {
    const { name, seq } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    const defaultProject = projects.find((project) => project.key === routeProjectKey) ?? projects[0]
    if (name !== "createEpic" || !defaultProject) return null

    return (
        <CreateEpicSession
            key={seq}
            workspace={workspace}
            projects={projects}
            defaultProjectId={defaultProject.project_id}
        />
    )
}

type CreateEpicSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
}

function CreateEpicSession({ workspace, projects, defaultProjectId }: CreateEpicSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const { createEpic } = useProjectEpics(workspace, projectId)
    const { assignable } = useWorkspacePeople(workspace)
    const navigate = useNavigate()
    const key = projects.find((project) => project.project_id === projectId)?.key ?? ""

    return (
        <NewEpicDialog
            open
            onOpenChange={(open) => !open && closeOverlay()}
            projects={projects}
            projectId={projectId}
            onProjectChange={setProjectId}
            assignable={assignable}
            onCreate={createEpic}
            onOpenEpic={(epic_id) =>
                navigate({ to: "/$workspace/projects/$key/epics/$epic_id", params: { workspace, key, epic_id } })
            }
        />
    )
}
