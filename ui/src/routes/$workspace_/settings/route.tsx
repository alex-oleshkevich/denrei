import { createFileRoute, Outlet } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"
import { SettingsLayout } from "@/layouts/SettingsLayout"

// Outside the app shell: its own navigation replaces the sidebar, so it runs the same guard as `$workspace/route.tsx`.
export const Route = createFileRoute("/$workspace_/settings")({
    beforeLoad: async ({ context, params, location }) => {
        const user = await requireUser(context, location.href)
        if (!user.workspaces.some((member) => member.slug === params.workspace)) throw homeRedirect(user)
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
