import { createFileRoute, Outlet } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"
import { SettingsLayout } from "@/layouts/SettingsLayout"

export const Route = createFileRoute("/$workspace_/settings")({
    beforeLoad: async ({ context, params, location }) => {
        const user = await requireUser(context, location.href)
        if (!user.workspaces.some((member) => member.slug === params.workspace)) throw homeRedirect(user)
        return { user }
    },
    component: SettingsRoute,
})

function SettingsRoute() {
    const { workspace } = Route.useParams()
    return (
        <SettingsLayout workspace={workspace}>
            <Outlet />
        </SettingsLayout>
    )
}
