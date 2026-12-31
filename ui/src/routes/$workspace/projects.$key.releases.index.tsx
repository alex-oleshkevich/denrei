import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { createFileRoute, Link } from "@tanstack/react-router"
import { IssueListLoading } from "@/features/issues"
import { ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { ProjectReleases, parseReleasesSearch } from "@/features/releases"
import { useDocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/releases/")({
    staticData: { scrollsInside: true, createCommand: "new-release" },
    validateSearch: parseReleasesSearch,
    component: ProjectReleasesRoute,
})

function ProjectReleasesRoute() {
    const { workspace, key: routeKey } = Route.useParams()
    const key = routeKey.toUpperCase()
    useDocumentTitle(["Releases", key])
    const search = Route.useSearch()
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

    if (!project) {
        return (
            <>
                <ProjectHeader workspace={workspace} projectKey={key} crumbs={[{ label: "Releases" }]} />
                <IssueListLoading />
            </>
        )
    }

    return (
        <ProjectReleases
            key={project.project_id}
            workspace={workspace}
            project={project}
            search={search}
            onSearchChange={(next) => navigate({ to: ".", search: next, replace: true })}
        />
    )
}
