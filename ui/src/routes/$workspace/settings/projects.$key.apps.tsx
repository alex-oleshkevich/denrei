import { createFileRoute } from "@tanstack/react-router"
import { ProjectApps } from "@/features/apps"
import { useWorkspaceProjects } from "@/features/projects"
import { SettingsDialog } from "@/layouts/SettingsLayout"

type AppsSearch = { app?: string }

export const Route = createFileRoute("/$workspace/settings/projects/$key/apps")({
    staticData: { title: "Apps · Settings" },
    validateSearch: (search: Record<string, unknown>): AppsSearch => ({
        app: typeof search.app === "string" ? search.app : undefined,
    }),
    component: ProjectAppsRoute,
})

function ProjectAppsRoute() {
    const { workspace, key } = Route.useParams()
    const { app } = Route.useSearch()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null

    return (
        <SettingsDialog
            title="Apps"
            crumb={project.name}
            description={app === undefined ? `What ${project.name} ships, with each live version.` : undefined}
        >
            <ProjectApps workspace={workspace} project={project} app_id={app} />
        </SettingsDialog>
    )
}
