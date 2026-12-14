import { ErrorState } from "@denrei/kit/components/app/route-states"
import { SettingsTitle } from "@denrei/kit/components/app/settings/layout"
import { createFileRoute, Link } from "@tanstack/react-router"
import { RunnersSection, useRunners } from "@/features/settings"
import { SettingsPage } from "@/layouts/SettingsLayout"
import { useWorkspaceAccess } from "@/layouts/use-live-sync"
import { MANAGER_ROLES } from "@/lib/roles"

export const Route = createFileRoute("/$workspace/settings/runners")({
    staticData: { title: "Runners · Settings" },
    component: RunnersRoute,
})

function RunnersRoute() {
    const { workspace } = Route.useParams()
    const { user } = Route.useRouteContext()
    const hasAccess = useWorkspaceAccess(workspace)
    const { runners, ...rest } = useRunners(workspace)
    const role = user.workspaces.find((membership) => membership.slug === workspace)?.role ?? ""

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
            <SettingsTitle title="Runners" description="Coding agents running on your machines." />
            <RunnersSection
                workspace={workspace}
                runners={runners}
                canManage={MANAGER_ROLES.includes(role)}
                appUrl={location.origin}
                {...rest}
            />
        </SettingsPage>
    )
}
