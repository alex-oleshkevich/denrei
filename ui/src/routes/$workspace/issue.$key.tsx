import { createFileRoute } from "@tanstack/react-router"
import { IssuePage, useProjectIssues } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { DocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/issue/$key")({
    staticData: { hidesBottomNav: true, backsThroughHistory: true },
    component: IssueRoute,
})

function IssueRoute() {
    const { workspace, key } = Route.useParams()
    const { user, workspace: membership } = Route.useRouteContext()
    return (
        <>
            <IssueTitle workspace={workspace} issueKey={key} />
            <IssuePage workspace={workspace} issueKey={key} viewer={{ user_id: user.user_id, role: membership.role }} />
        </>
    )
}

type IssueTitleProps = { workspace: string; issueKey: string }

function IssueTitle({ workspace, issueKey }: IssueTitleProps) {
    const { projects } = useWorkspaceProjects(workspace)
    const dash = issueKey.lastIndexOf("-")
    const project = projects.find((candidate) => candidate.key === issueKey.slice(0, dash).toUpperCase())
    const key = issueKey.toUpperCase()
    if (!project) return <DocumentTitle parts={[key]} />
    return <ProjectIssueTitle workspace={workspace} projectId={project.project_id} issueKey={key} />
}

type ProjectIssueTitleProps = { workspace: string; projectId: string; issueKey: string }

function ProjectIssueTitle({ workspace, projectId, issueKey }: ProjectIssueTitleProps) {
    const { issues } = useProjectIssues(workspace, projectId)
    const number = Number(issueKey.slice(issueKey.lastIndexOf("-") + 1))
    const issue = issues.find((candidate) => candidate.number === number)
    return <DocumentTitle parts={[issue ? `${issueKey} ${issue.title}` : issueKey]} />
}
