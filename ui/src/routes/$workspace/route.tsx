import { createFileRoute, Outlet, useMatch, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { openOverlay, usePageCommandContext } from "@/commands"
import { CreateIssueHost } from "@/features/issues"
import { FavoritePages, useFavoritePages } from "@/features/pages"
import {
    CreateProjectDialog,
    ProjectNavLink,
    SidebarProjects,
    useLeaveDeletedProject,
    useWorkspaceProjects,
} from "@/features/projects"
import { AppShell } from "@/layouts/AppShell"
import { PanelLayout } from "@/layouts/PanelLayout"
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
    useLeaveDeletedProject(workspace.slug, projects)
    const favoritePages = useFavoritePages(workspace.slug)
    const [isCreatingProject, setIsCreatingProject] = useState(false)
    const [revealedProjectId, setRevealedProjectId] = useState<string>()
    const isSettings = useMatch({ from: "/$workspace/settings", shouldThrow: false }) !== undefined
    const projectMatch = useMatch({ from: "/$workspace/projects/$key/$section", shouldThrow: false })
    const issueMatch = useMatch({ from: "/$workspace/issue/$key", shouldThrow: false })
    const routeProjectKey =
        projectMatch?.params.key ??
        issueMatch?.params.key.slice(0, issueMatch.params.key.lastIndexOf("-")).toUpperCase()
    usePageCommandContext({
        projects: { create: () => setIsCreatingProject(true), list: projects },
        issues: { create: () => openOverlay("createIssue") },
    })

    const create = async (input: Parameters<typeof createProject>[0]) => {
        const project = await createProject(input)
        setRevealedProjectId(project.project_id)
    }

    return (
        <AppShell
            workspace={workspace}
            workspaces={user.workspaces}
            user={user}
            showWorkspaceMenu={!isSettings}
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
                        <FavoritePages workspace={workspace.slug} pages={favoritePages} />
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
            {isSettings ? (
                <Outlet />
            ) : (
                <PanelLayout>
                    <Outlet />
                </PanelLayout>
            )}
            <CreateIssueHost workspace={workspace.slug} projects={projects} routeProjectKey={routeProjectKey} />
            <CreateProjectDialog open={isCreatingProject} onOpenChange={setIsCreatingProject} onCreate={create} />
        </AppShell>
    )
}
