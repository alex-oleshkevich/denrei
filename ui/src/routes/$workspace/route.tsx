import { createFileRoute, Outlet, useMatch, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { closeOverlay, openOverlay, usePageCommandContext } from "@/commands"
import { CreateAppHost } from "@/features/apps"
import { CreateEpicHost } from "@/features/epics"
import { CreateIssueHost } from "@/features/issues"
import { CreateLoopHost } from "@/features/loops"
import { FavoritePages, useFavoritePages, useNewPage } from "@/features/pages"
import {
    CreateProjectDialog,
    ProjectNavLink,
    SidebarProjects,
    useLeaveDeletedProject,
    useRouteProjectKey,
    useWorkspaceProjects,
} from "@/features/projects"
import { CreateReleaseHost } from "@/features/releases"
import { AppShell, MobileNav } from "@/layouts/AppShell"
import { PanelLayout } from "@/layouts/PanelLayout"
import { SettingsNav } from "@/layouts/SettingsLayout"
import { WorkspaceNav } from "@/layouts/Sidebar"
import { MANAGER_ROLES } from "@/lib/roles"
import { WorkspaceApp } from "@/pwa/WorkspaceApp"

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
    const { projects, isLoading: isLoadingProjects, createProject } = useWorkspaceProjects(workspace.slug)
    useLeaveDeletedProject(workspace.slug, projects)
    const favoritePages = useFavoritePages(workspace.slug)
    const [isCreatingProject, setIsCreatingProject] = useState(false)
    const [revealedProjectId, setRevealedProjectId] = useState<string>()
    const isSettings = useMatch({ from: "/$workspace/settings", shouldThrow: false }) !== undefined
    const routeProjectKey = useRouteProjectKey()
    const issueTab = useMatch({
        from: "/$workspace/projects/$key/$section",
        shouldThrow: false,
        select: (match) => (match.params.section === "issues" ? (match.search.tab ?? "active") : undefined),
    })
    const routeProject = projects.find((project) => project.key === routeProjectKey)
    const newPage = useNewPage(workspace.slug, routeProject?.project_id ?? null)
    const goToSettings = (section: "agents" | "labels" | "members" | "mcp-servers") =>
        router.navigate({ to: `/$workspace/settings/${section}`, params: { workspace: workspace.slug } })
    const projectsContext = { create: () => setIsCreatingProject(true), list: projects }
    const epics = { create: () => openOverlay("createEpic") }
    const pages = { create: () => void newPage() }
    const loops = { create: () => openOverlay("createLoop") }
    const labels = {
        create: () => {
            openOverlay("createLabel")
            void goToSettings("labels").catch(closeOverlay)
        },
    }
    const statusProject = routeProject ?? projects[0]
    const releaseStatuses = statusProject && {
        create: (category: "planning" | "stabilizing") => {
            openOverlay(category === "planning" ? "createPlanningStatus" : "createStabilizingStatus")
            void router
                .navigate({
                    to: "/$workspace/settings/projects/$key/statuses",
                    params: { workspace: workspace.slug, key: statusProject.key },
                })
                .catch(closeOverlay)
        },
    }
    const agents = {
        create: () => {
            openOverlay("createAgent")
            void goToSettings("agents").catch(closeOverlay)
        },
    }
    const mcpServers = {
        create: () => {
            openOverlay("addMcpServer")
            void goToSettings("mcp-servers").catch(closeOverlay)
        },
    }
    const members = MANAGER_ROLES.includes(workspace.role)
        ? {
              invite: () => {
                  openOverlay("inviteMembers")
                  void goToSettings("members").catch(closeOverlay)
              },
          }
        : undefined
    usePageCommandContext(
        { projects: projectsContext, epics, pages, loops, labels, releaseStatuses, agents, mcpServers, members },
        "shell",
    )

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
            bottomNav={
                <MobileNav
                    workspace={workspace.slug}
                    projectKeys={projects.map((project) => project.key)}
                    isLoadingProjects={isLoadingProjects}
                    routeProjectKey={routeProjectKey}
                />
            }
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
            <WorkspaceApp slug={workspace.slug} name={workspace.name} />
            <CreateIssueHost
                workspace={workspace.slug}
                projects={projects}
                routeProjectKey={routeProjectKey}
                issueTab={issueTab}
            />
            <CreateEpicHost workspace={workspace.slug} projects={projects} routeProjectKey={routeProjectKey} />
            <CreateLoopHost
                workspace={workspace.slug}
                viewerId={user.user_id}
                canManage={MANAGER_ROLES.includes(workspace.role)}
            />
            <CreateReleaseHost workspace={workspace.slug} projects={projects} routeProjectKey={routeProjectKey} />
            <CreateAppHost workspace={workspace.slug} projects={projects} routeProjectKey={routeProjectKey} />
            <CreateProjectDialog open={isCreatingProject} onOpenChange={setIsCreatingProject} onCreate={create} />
        </AppShell>
    )
}
