import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { createFileRoute, Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { IssueListLoading } from "@/features/issues"
import { OverviewPage } from "@/features/overview"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/overview")({
    component: ProjectOverviewRoute,
})

function ProjectOverviewRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Overview", key])
    const { user, workspace: membership } = Route.useRouteContext()
    const { projects, isLoading } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)

    if (!isLoading && !project) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[]} />
                <NotFoundState home={<Link to="/" />} />
            </>
        )
    }

    const renderHeader = (actions?: ReactNode) => (
        <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Overview" }]} actions={actions} />
    )

    if (!project) {
        return (
            <>
                {renderHeader()}
                <IssueListLoading />
            </>
        )
    }

    return (
        <OverviewPage
            workspace={workspace}
            project_key={key}
            viewer={{ user_id: user.user_id, role: membership.role }}
            renderHeader={renderHeader}
        />
    )
}
