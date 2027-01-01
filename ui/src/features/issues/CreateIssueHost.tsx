import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import {
    type CreateIssueEpic,
    type CreateIssueParent,
    type CreateIssueRelease,
    closeOverlay,
    useOverlayRequest,
} from "@/commands"
import { useProjectApps } from "@/features/apps"
import type { ProjectData } from "@/features/projects"
import { useProjectReleases } from "@/features/releases/releases-data"
import { CreateIssueDialog } from "./CreateIssueDialog"
import { useWorkspacePeople } from "./issue-people"
import { type StatusCategory, useCreateIssue, useProjectStatuses } from "./issues-data"
import { useWorkspaceLabels } from "./labels-data"
import { ISSUE_TAB_CATEGORIES, type IssueTab } from "./view-search"

export type CreateIssueHostProps = {
    workspace: string
    projects: readonly ProjectData[]
    routeProjectKey?: string
    issueTab?: IssueTab | "active"
}

export function CreateIssueHost({ workspace, projects, routeProjectKey, issueTab }: CreateIssueHostProps) {
    const { name, seq, defaults } = useOverlayRequest()
    const { parent, epic, release } = defaults ?? {}
    const presetProjectId = (parent ?? epic ?? release)?.project_id ?? defaults?.projectId
    const defaultProject = presetProjectId
        ? projects.find((project) => project.project_id === presetProjectId)
        : (projects.find((project) => project.key === routeProjectKey) ?? projects[0])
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
            fallbackCategories={
                issueTab && issueTab !== "all" && issueTab !== "trashed" ? ISSUE_TAB_CATEGORIES[issueTab] : undefined
            }
            parent={parent}
            epic={epic}
            release={release}
        />
    )
}

type CreateIssueSessionProps = {
    workspace: string
    projects: readonly ProjectData[]
    defaultProjectId: string
    statusId?: string
    fallbackCategories?: readonly StatusCategory[]
    parent?: CreateIssueParent
    epic?: CreateIssueEpic
    release?: CreateIssueRelease
}

function CreateIssueSession({
    workspace,
    projects,
    defaultProjectId,
    statusId,
    fallbackCategories,
    parent,
    epic,
    release,
}: CreateIssueSessionProps) {
    const [projectId, setProjectId] = useState(defaultProjectId)
    const { statuses, isLoading, error, retry } = useProjectStatuses(workspace, projectId)
    const createIssue = useCreateIssue(workspace, projectId)
    const { people, assignable, agents } = useWorkspacePeople(workspace)
    const labels = useWorkspaceLabels(workspace)
    const { releases, reloadRelease } = useProjectReleases(workspace, projectId)
    const { apps } = useProjectApps(workspace, projectId)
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
            agents={agents}
            workspace={workspace}
            labels={labels}
            releases={releases}
            onReloadRelease={reloadRelease}
            apps={apps}
            defaultStatusId={statusId}
            fallbackCategories={fallbackCategories}
            parent={parent}
            epic={epic}
            release={release}
            onCreate={createIssue}
            onOpenIssue={(key) => {
                closeOverlay()
                void navigate({ to: "/$workspace/issue/$key", params: { workspace, key } })
            }}
        />
    )
}
