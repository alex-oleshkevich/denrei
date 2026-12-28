import { CreateAppHost } from "@/features/apps"
import { CreateEnvironmentHost } from "@/features/environments"
import { CreateEpicHost } from "@/features/epics"
import { CreateIssueHost, type CreateIssueHostProps } from "@/features/issues"
import { CreateLoopHost, type CreateLoopHostProps } from "@/features/loops"
import { CreateMockupHost } from "@/features/plans/design/mockups/CreateMockupHost"
import { CreateProjectDialog, type CreateProjectDialogProps } from "@/features/projects"
import { CreateReleaseHost } from "@/features/releases"

export type CreateDialogsProps = CreateIssueHostProps &
    CreateLoopHostProps & { projectDialog: CreateProjectDialogProps }

export function CreateDialogs({
    workspace,
    projects,
    routeProjectKey,
    issueTab,
    viewerId,
    canManage,
    projectDialog,
}: CreateDialogsProps) {
    const project = { workspace, projects, routeProjectKey }
    return (
        <>
            <CreateIssueHost {...project} issueTab={issueTab} />
            <CreateEpicHost {...project} />
            <CreateLoopHost workspace={workspace} viewerId={viewerId} canManage={canManage} />
            <CreateMockupHost workspace={workspace} projects={projects} />
            <CreateReleaseHost {...project} />
            <CreateEnvironmentHost {...project} />
            <CreateAppHost {...project} />
            <CreateProjectDialog {...projectDialog} />
        </>
    )
}
