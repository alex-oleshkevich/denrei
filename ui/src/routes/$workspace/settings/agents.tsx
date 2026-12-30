import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useDropOverlayRequest } from "@/commands"
import { AgentsSection, useAgents } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/agents")({
    staticData: { title: "Agents · Settings" },
    component: AgentsRoute,
})

function AgentsRoute() {
    const { workspace } = Route.useParams()
    const { user } = Route.useRouteContext()
    const hasAccess = useWorkspaceAccess(workspace)
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""
    const canManage = MANAGER_ROLES.includes(role)
    const agents = useAgents(workspace, canManage)
    useDropOverlayRequest("createAgent", !hasAccess)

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
            <SettingsTitle title="Agents" description="The agents working in this workspace." />
            <AgentsSection canManage={canManage} {...agents} />
        </SettingsPage>
    )
}
