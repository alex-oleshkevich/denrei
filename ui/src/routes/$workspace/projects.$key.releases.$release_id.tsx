import { createFileRoute } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { ReleasePage, releaseLabel, useProjectReleases } from "@/features/releases"
import { DocumentTitle } from "@/lib/document-title"

export const Route = createFileRoute("/$workspace/projects/$key/releases/$release_id")({
    component: ReleaseRoute,
})

function ReleaseRoute() {
    const { workspace, key: routeKey, release_id } = Route.useParams()
    const { user, workspace: membership } = Route.useRouteContext()
    const key = routeKey.toUpperCase()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    return (
        <>
            {project ? (
                <ProjectReleaseTitle
                    workspace={workspace}
                    projectId={project.project_id}
                    projectKey={key}
                    release_id={release_id}
                />
            ) : (
                <DocumentTitle parts={["Releases", key]} />
            )}
            <ReleasePage
                workspace={workspace}
                projectKey={key}
                release_id={release_id}
                viewer={{ user_id: user.user_id, role: membership.role }}
            />
        </>
    )
}

type ProjectReleaseTitleProps = { workspace: string; projectId: string; projectKey: string; release_id: string }

function ProjectReleaseTitle({ workspace, projectId, projectKey, release_id }: ProjectReleaseTitleProps) {
    const { releases } = useProjectReleases(workspace, projectId)
    const release = releases.find((candidate) => candidate.release_id === release_id)
    return <DocumentTitle parts={[release && releaseLabel(release), "Releases", projectKey]} />
}
