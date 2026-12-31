import { createFileRoute } from "@tanstack/react-router"
import { useMemo } from "react"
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
    // The context is a new object after every navigation, a tab switch included, so only its values are read.
    const user_id = Route.useRouteContext({ select: ({ user }) => user.user_id })
    const role = Route.useRouteContext({ select: (context) => context.workspace.role })
    const viewer = useMemo(() => ({ user_id, role }), [user_id, role])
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
            <EpicPage workspace={workspace} projectKey={key} epic_id={epic_id} viewer={viewer} />
        </>
    )
}

type ProjectEpicTitleProps = { workspace: string; projectId: string; projectKey: string; epic_id: string }

function ProjectEpicTitle({ workspace, projectId, projectKey, epic_id }: ProjectEpicTitleProps) {
    const { epics } = useProjectEpics(workspace, projectId)
    const epic = epics.find((candidate) => candidate.epic_id === epic_id)
    return <DocumentTitle parts={[epic?.title, "Epics", projectKey]} />
}
