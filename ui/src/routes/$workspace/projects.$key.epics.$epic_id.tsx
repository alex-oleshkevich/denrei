import { createFileRoute } from "@tanstack/react-router"
import { EpicPage, parseEpicDetailSearch } from "@/features/epics"
import { useProjectEpics } from "@/features/issues"
import { useWorkspaceProjects } from "@/features/projects"
import { DocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/epics/$epic_id")({
    validateSearch: parseEpicDetailSearch,
    component: EpicRoute,
})

function EpicRoute() {
    const { workspace, key: routeKey, epic_id } = Route.useParams()
    const key = routeKey.toUpperCase()
    const { user, workspace: membership } = Route.useRouteContext()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    return (
        <>
            {project ? (
                <ProjectEpicTitle
                    workspace={workspace}
                    projectId={project.project_id}
                    projectKey={key}
                    epic_id={epic_id}
                />
            ) : (
                <DocumentTitle parts={["Epics", key]} />
            )}
            <EpicPage
                workspace={workspace}
                projectKey={key}
                epic_id={epic_id}
                viewer={{ user_id: user.user_id, role: membership.role }}
                search={search}
                onSearchChange={(next) => navigate({ to: ".", search: next, replace: true, resetScroll: false })}
            />
        </>
    )
}

type ProjectEpicTitleProps = { workspace: string; projectId: string; projectKey: string; epic_id: string }

function ProjectEpicTitle({ workspace, projectId, projectKey, epic_id }: ProjectEpicTitleProps) {
    const { epics } = useProjectEpics(workspace, projectId)
    const epic = epics.find((candidate) => candidate.epic_id === epic_id)
    return <DocumentTitle parts={[epic?.title, "Epics", projectKey]} />
}
