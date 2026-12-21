import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ProjectApps } from "@/features/apps"
import { useWorkspaceProjects } from "@/features/projects"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

type AppsSearch = { app?: string }

export const Route = createFileRoute("/$workspace/settings/projects/$key_/apps")({
    staticData: { title: "Apps · Settings" },
    validateSearch: (search: Record<string, unknown>): AppsSearch => ({
        app: typeof search.app === "string" ? search.app : undefined,
    }),
    component: ProjectAppsRoute,
})

function ProjectAppsRoute() {
    const { workspace, key } = Route.useParams()
    const { app } = Route.useSearch()
    const hasAccess = useWorkspaceAccess(workspace)
    const { projects, isLoading, error } = useWorkspaceProjects(workspace)
    const project = projects.find((candidate) => candidate.key === key)
    const home = <Link to="/" />

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={home}
            />
        )
    }
    if (error) return <ErrorState line="Could not load projects." onReload={() => location.reload()} home={home} />
    if (isLoading)
        return (
            <SettingsPage>
                <Skeleton className="h-6 w-48" />
                <Skeleton className="mt-6 h-48 w-full" />
            </SettingsPage>
        )
    if (!project) return <NotFoundState home={home} />

    return (
        <SettingsPage>
            <ProjectApps workspace={workspace} project={project} app_id={app} />
        </SettingsPage>
    )
}
