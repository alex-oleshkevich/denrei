import { createFileRoute, Outlet, useRouter } from "@tanstack/react-router"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { AppShell } from "@/layouts/AppShell"

export const Route = createFileRoute("/$workspace")({
    beforeLoad: async ({ context, params, location }) => {
        const user = await requireUser(context, location.href)
        const workspace = user.workspaces.find((member) => member.slug === params.workspace)
        if (!workspace) throw homeRedirect(user)
        return { user, workspace }
    },
    component: WorkspaceShell,
})

function WorkspaceShell() {
    const { config, user, workspace } = Route.useRouteContext()
    const router = useRouter()
    const signOut = useSignOut()

    return (
        <AppShell
            workspace={workspace}
            workspaces={user.workspaces}
            user={user}
            // None mode has no session to end.
            onSignOut={
                config.auth_mode === "none"
                    ? undefined
                    : () => signOut.mutate(undefined, { onSuccess: () => router.navigate({ to: "/" }) })
            }
        >
            <Outlet />
        </AppShell>
    )
}
