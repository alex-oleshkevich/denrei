import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { type CreateIssueEpic, type CreateIssueParent, closeOverlay, useOverlayRequest } from "@/commands"
import type { ProjectData } from "@/features/projects"
import { CreateIssueDialog } from "./CreateIssueDialog"
import { useWorkspacePeople } from "./issue-people"
import { useCreateIssue, useProjectStatuses } from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"

export type CreateIssueHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
}

export function CreateIssueHost({ workspace, projects, routeProjectKey }: CreateIssueHostProps) {
    const { name, seq, defaults } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    const { parent, epic } = defaults ?? {}
    const presetProjectId = (parent ?? epic)?.project_id
    const defaultProject =
        projects.find((project) => project.project_id === presetProjectId) ??
        projects.find((project) => project.key === routeProjectKey) ??
        projects[0]
    const hasNoProject = name === "createIssue" && !defaultProject
    useEffect(() => {
        if (hasNoProject) closeOverlay()
    }, [hasNoProject])
    if (name !== "createIssue" || !defaultProject) return null

    return (
        <CreateIssueSession
            key={seq}
            workspace={workspace}
            projects={projects}
            defaultProjectId={defaultProject.project_id}
            statusId={defaults?.statusId}
            parent={parent}
            epic={epic}
        />
    )
}

type CreateIssueSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
    statusId?: string
    parent?: CreateIssueParent
    epic?: CreateIssueEpic
}

function CreateIssueSession({
    workspace,
    projects,
    defaultProjectId,
    statusId,
    parent,
    epic,
}: CreateIssueSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const { statuses, isLoading, error, retry } = useProjectStatuses(workspace, projectId)
    const createIssue = useCreateIssue(workspace, projectId)
    const { people, assignable } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const navigate = useNavigate()

    return (
        <CreateIssueDialog
            open
            onOpenChange={(open) => !open && closeOverlay()}
            projects={projects}
            projectId={projectId}
            onProjectChange={setProjectId}
            statuses={statuses}
            isLoadingStatuses={isLoading}
            hasStatusesError={error !== undefined}
            onRetryStatuses={retry}
            people={people}
            assignable={assignable}
            workspace={workspace}
            labels={labels}
            defaultStatusId={statusId}
            parent={parent}
            epic={epic}
            onCreate={createIssue}
            onOpenIssue={(key) => {
                closeOverlay()
                void navigate({ to: "/$workspace/issue/$key", params: { workspace, key } })
            }}
        />
    )
}
