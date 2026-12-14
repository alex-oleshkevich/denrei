import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useWorkspaceProjects } from "@/features/projects"
import { ConnectionsSection, useConnections } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/api-keys")({
    staticData: { title: "API keys · Settings" },
    component: ApiKeysRoute,
})

function ApiKeysRoute() {
    const { workspace } = Route.useParams()
    const hasAccess = useWorkspaceAccess(workspace)
    const connections = useConnections(workspace)
    const projects = useWorkspaceProjects(workspace)

    if (!hasAccess) {
        return (
            <ErrorState
                line="You no longer have access to this workspace."
                onReload={() => location.reload()}
                home={<Link to="/" />}
            />
        )
    }

    return (
        <SettingsPage>
            <SettingsTitle title="API keys" description="Keys and logins that act for you." />
            <ConnectionsSection
                {...connections}
                isLoading={connections.isLoading || projects.isLoading}
                error={connections.error ?? (projects.error ? "Could not load projects. Try again." : undefined)}
                projects={projects.projects}
            />
        </SettingsPage>
    )
}
