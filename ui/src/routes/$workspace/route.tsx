import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { createFileRoute, Outlet, useMatch, useRouter } from "@tanstack/react-router"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { homeRedirect, requireUser } from "@/auth/guards"
import { useSignOut } from "@/auth/mutations"
import { closeOverlay, openOverlay, useOverlayRequest, usePageCommandContext } from "@/commands"
import { FavoritePages, useFavoritePages, useNewPage } from "@/features/pages"
import {
    ProjectNavLink,
    ProjectTabs,
    SidebarProjects,
    useLeaveDeletedProject,
    useProjectSectionId,
    useRouteProjectKey,
    useWorkspaceProjects,
} from "@/features/projects"
import { AppShell, MobileNav } from "@/layouts/AppShell"
import { PanelLayout } from "@/layouts/PanelLayout"
import { SettingsNav } from "@/layouts/SettingsLayout"
import { WorkspaceNav } from "@/layouts/Sidebar"
import { lazyPart } from "@/lib/lazy-part"
import { nextPaint } from "@/lib/next-paint"
import { MANAGER_ROLES } from "@/lib/roles"
import type { CreateDialogsProps } from "@/overlays/CreateDialogs"
import { WorkspaceApp } from "@/pwa/WorkspaceApp"

const CreateDialogs = lazyPart(() => import("@/overlays/CreateDialogs"), "CreateDialogs")

let openedPathname: string | undefined

export const Route = createFileRoute("/$workspace")({
    beforeLoad: async ({ context, params, location, preload }) => {
        const user = await requireUser(context, location.href)
        const workspace = user.workspaces.find((member) => member.slug === params.workspace)
        if (!workspace) throw homeRedirect(user)
        // The clicked link answers in the next frame; drawing the page first would hold it back.
        if (!preload && location.pathname !== openedPathname) {
            openedPathname = location.pathname
            await nextPaint()
        }
        return { user, workspace }
    },
    component: WorkspaceShell,
})

function WorkspaceShell() {
    const { config, user, workspace } = Route.useRouteContext()
    const router = useRouter()
    const { mutate: signOut } = useSignOut()
    const { projects, isLoading: isLoadingProjects, createProject } = useWorkspaceProjects(workspace.slug)
    useLeaveDeletedProject(workspace.slug, projects)
    const favoritePages = useFavoritePages(workspace.slug)
    const [isCreatingProject, setIsCreatingProject] = useState(false)
    const isSettings = useMatch({ from: "/$workspace/settings", shouldThrow: false }) !== undefined
    const isZen = useMatch({
        from: "/$workspace/plans/$plan_id",
        shouldThrow: false,
        select: (match) => match.search.zen === true,
    })
    const routeProjectKey = useRouteProjectKey()
    const issueTab = useMatch({
        from: "/$workspace/projects/$key/$section",
        shouldThrow: false,
        select: (match) => (match.params.section === "issues" ? (match.search.tab ?? "active") : undefined),
    })
    const routeProject = projects.find((project) => project.key === routeProjectKey)
    const sectionId = useProjectSectionId()
    const isMobile = useIsMobile()
    const hasProjectTabs = !isMobile && (routeProject !== undefined || isLoadingProjects)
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
    const canManage = MANAGER_ROLES.includes(workspace.role)
    const environments = canManage ? { create: () => openOverlay("createEnvironment") } : undefined
    const members = canManage
        ? {
              invite: () => {
                  openOverlay("inviteMembers")
                  void goToSettings("members").catch(closeOverlay)
              },
          }
        : undefined
    usePageCommandContext(
        {
            projects: projectsContext,
            epics,
            pages,
            loops,
            labels,
            releaseStatuses,
            agents,
            mcpServers,
            members,
            environments,
        },
        "shell",
    )

    // The sidebar is memoized, so its props keep their identity while the page changes.
    const signOutToHome = useCallback(
        () => signOut(undefined, { onSuccess: () => router.navigate({ to: "/" }) }),
        [signOut, router],
    )
    const sidebarNav = useMemo(
        () =>
            isSettings ? (
                <SettingsNav
                    workspace={workspace.slug}
                    canManage={canManage}
                    projectLinks={(query) =>
                        projects
                            .filter((project) => project.name.toLowerCase().includes(query))
                            .map((project) => (
                                <ProjectNavLink key={project.project_id} workspace={workspace.slug} project={project} />
                            ))
                    }
                />
            ) : (
                <WorkspaceNav workspace={workspace.slug}>
                    <FavoritePages workspace={workspace.slug} pages={favoritePages} />
                    <SidebarProjects
                        workspace={workspace.slug}
                        projects={projects}
                        onNewProject={() => setIsCreatingProject(true)}
                    />
                </WorkspaceNav>
            ),
        [isSettings, workspace.slug, canManage, projects, favoritePages],
    )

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
            isZen={isZen}
            panelClassName={isSettings ? "bg-settings-panel" : undefined}
            sidebarNav={sidebarNav}
            onSignOut={config.auth_mode === "none" ? undefined : signOutToHome}
        >
            {isSettings ? (
                <Outlet />
            ) : (
                <PanelLayout
                    isZen={isZen}
                    tabs={
                        hasProjectTabs &&
                        sectionId &&
                        routeProjectKey && (
                            <ProjectTabs
                                workspace={workspace.slug}
                                projectKey={routeProjectKey}
                                sectionId={sectionId}
                            />
                        )
                    }
                >
                    <Outlet />
                </PanelLayout>
            )}
            <WorkspaceApp slug={workspace.slug} name={workspace.name} />
            <LazyCreateDialogs
                workspace={workspace.slug}
                projects={projects}
                routeProjectKey={routeProjectKey}
                issueTab={issueTab}
                viewerId={user.user_id}
                canManage={canManage}
                projectDialog={{ open: isCreatingProject, onOpenChange: setIsCreatingProject, onCreate: createProject }}
            />
        </AppShell>
    )
}

function LazyCreateDialogs(props: CreateDialogsProps) {
    const { name } = useOverlayRequest()
    useEffect(() => closeOverlay, [])
    if (!name?.startsWith("create") && !props.projectDialog.open) return null

    return (
        <Suspense fallback={null}>
            <CreateDialogs {...props} />
        </Suspense>
    )
}
