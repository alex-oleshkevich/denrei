import { createFileRoute } from "@tanstack/react-router"
import { ProjectApps, type ProjectAppsProps, useProjectApps } from "@/features/apps"
import { useWorkspaceProjects } from "@/features/projects"
import { SettingsDialog } from "@/layouts/SettingsLayout"

type AppsSearch = { app?: string; statuses?: true }

export const Route = createFileRoute("/$workspace/settings/projects/$key/apps")({
    staticData: { title: "Apps · Settings" },
    validateSearch: (search: Record<string, unknown>): AppsSearch => ({
        app: typeof search.app === "string" ? search.app : undefined,
        statuses: search.statuses === true ? true : undefined,
    }),
    component: ProjectAppsRoute,
})

function ProjectAppsRoute() {
    const { workspace, key } = Route.useParams()
    const { app, statuses } = Route.useSearch()
    const { projects } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    if (!project) return null

    return <ProjectAppsDialog workspace={workspace} project={project} app_id={app} showStatuses={statuses} />
}

function ProjectAppsDialog({ workspace, project, app_id, showStatuses }: ProjectAppsProps) {
    const { apps } = useProjectApps(workspace, project.project_id)
    const statusesOf = showStatuses && apps.find((candidate) => candidate.app_id === app_id)
    let description = app_id === undefined ? `What ${project.name} ships, with each live version.` : undefined
    if (statusesOf)
        description = `The steps ${statusesOf.name} goes through in a release. CI can send a status name, or a category such as “live”.`

    return (
        <SettingsDialog
            title={statusesOf ? "Delivery statuses" : "Apps"}
            crumb={statusesOf ? statusesOf.name : project.name}
            description={description}
        >
            <ProjectApps workspace={workspace} project={project} app_id={app_id} showStatuses={showStatuses} />
        </SettingsDialog>
    )
}
