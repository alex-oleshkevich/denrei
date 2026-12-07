import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { ConnectionsSection, useConnections } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"

export const Route = createFileRoute("/$workspace/settings/api-keys")({
    component: ApiKeysRoute,
})

function ApiKeysRoute() {
    const { workspace } = Route.useParams()
    const hasAccess = useWorkspaceAccess(workspace)
    const connections = useConnections(workspace)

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
            <ConnectionsSection {...connections} />
        </SettingsPage>
    )
}
