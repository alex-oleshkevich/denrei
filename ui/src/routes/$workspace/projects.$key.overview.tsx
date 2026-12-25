import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { createFileRoute, Link } from "@tanstack/react-router"
import { IssueListLoading } from "@/features/issues"
import { OverviewPage, parseOverviewSearch } from "@/features/overview"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/overview")({
    validateSearch: parseOverviewSearch,
    component: ProjectOverviewRoute,
})

function ProjectOverviewRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Overview", key])
    const { day = "normal" } = Route.useSearch()
    const navigate = Route.useNavigate()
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

    return (
        <>
            <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Overview" }]} />
            {project ? (
                <OverviewPage
                    workspace={workspace}
                    project_key={key}
                    day={day}
                    onDayChange={(next) => navigate({ search: { day: next === "normal" ? undefined : next } })}
                />
            ) : (
                <IssueListLoading />
            )}
        </>
    )
}
