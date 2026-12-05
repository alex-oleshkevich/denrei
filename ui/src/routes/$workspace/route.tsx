import { createFileRoute, Outlet, useNavigate, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { usePageCommandContext } from "@/commands"
import { CreateProjectDialog, SidebarProjects, useWorkspaceProjects } from "@/features/projects"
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
    const navigate = useNavigate()
    const signOut = useSignOut()
    const { projects, createProject } = useWorkspaceProjects(workspace.slug)
    const [isCreatingProject, setIsCreatingProject] = useState(false)
    usePageCommandContext({ projects: { create: () => setIsCreatingProject(true) } })

    const create = async (input: Parameters<typeof createProject>[0]) => {
        const project = await createProject(input)
        await navigate({
            to: "/$workspace/settings/projects/$key",
            params: { workspace: workspace.slug, key: project.key },
        })
    }

    return (
        <AppShell
            workspace={workspace}
            workspaces={user.workspaces}
            user={user}
            sidebarNav={
                <SidebarProjects
                    workspace={workspace.slug}
                    projects={projects}
                    onNewProject={() => setIsCreatingProject(true)}
                />
            }
            onSignOut={
                config.auth_mode === "none"
                    ? undefined
                    : () => signOut.mutate(undefined, { onSuccess: () => router.navigate({ to: "/" }) })
            }
        >
            <Outlet />
            <CreateProjectDialog open={isCreatingProject} onOpenChange={setIsCreatingProject} onCreate={create} />
        </AppShell>
    )
}
