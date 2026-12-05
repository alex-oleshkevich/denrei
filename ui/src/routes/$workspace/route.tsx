import { createFileRoute, Outlet, useMatch, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { usePageCommandContext } from "@/commands"
import { CreateProjectDialog, ProjectNavLink, SidebarProjects, useWorkspaceProjects } from "@/features/projects"
import { AppShell } from "@/layouts/AppShell"
import { SettingsNav } from "@/layouts/SettingsLayout"
import { WorkspaceNav } from "@/layouts/Sidebar"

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
    const { projects, createProject } = useWorkspaceProjects(workspace.slug)
    const [isCreatingProject, setIsCreatingProject] = useState(false)
    const [revealedProjectId, setRevealedProjectId] = useState<string>()
    const isSettings = useMatch({ from: "/$workspace/settings", shouldThrow: false }) !== undefined
    usePageCommandContext({ projects: { create: () => setIsCreatingProject(true) } })

    const create = async (input: Parameters<typeof createProject>[0]) => {
        const project = await createProject(input)
        setRevealedProjectId(project.project_id)
    }

    return (
        <AppShell
            workspace={workspace}
            workspaces={user.workspaces}
            user={user}
            panelClassName={isSettings ? "bg-settings-panel" : undefined}
            sidebarNav={
                isSettings ? (
                    <SettingsNav
                        workspace={workspace.slug}
                        projectLinks={(query) =>
                            projects
                                .filter((project) => project.name.toLowerCase().includes(query))
                                .map((project) => (
                                    <ProjectNavLink
                                        key={project.project_id}
                                        workspace={workspace.slug}
                                        project={project}
                                    />
                                ))
                        }
                    />
                ) : (
                    <WorkspaceNav workspace={workspace.slug}>
                        <SidebarProjects
                            workspace={workspace.slug}
                            projects={projects}
                            revealedProjectId={revealedProjectId}
                            onNewProject={() => setIsCreatingProject(true)}
                        />
                    </WorkspaceNav>
                )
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
