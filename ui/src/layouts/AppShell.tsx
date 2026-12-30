import { BottomNav } from "@denrei/kit/components/app/bottom-nav"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Link, useLocation, useMatches } from "@tanstack/react-router"
import { BookOpen, CircleDot, LayoutGrid, Menu, MessagesSquare, PanelLeftOpen, Plus } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import {
    CommandButton,
    type PaletteWorkspace,
    useIsCommandAvailable,
    usePageCommandContext,
    useRunCommand,
} from "@/commands"
import { rememberAppHref } from "./app-return"
import { tabOf } from "./mobile-tabs"
import { useScrollsInside } from "./PanelLayout"
import { Sidebar, type SidebarProps } from "./Sidebar"
import { ShellDrawerProvider, useShellDrawer } from "./shell-drawer"

type AppFrameProps = {
    sidebar?: ReactNode
    drawerSidebar: ReactNode
    bottomNav?: ReactNode
    panelClassName?: string
    children: ReactNode
}

export function AppFrame({ sidebar, drawerSidebar, bottomNav, panelClassName, children }: AppFrameProps) {
    const scrollsInside = useScrollsInside()
    return (
        <ShellDrawerProvider drawer={drawerSidebar}>
            <div
                className={cn(
                    "@container/shell flex h-svh bg-frame max-md:flex-col max-md:bg-panel",
                    !scrollsInside && "max-md:h-auto max-md:min-h-svh",
                    bottomNav && "[--mobile-nav-height:calc(var(--spacing-header)+env(safe-area-inset-bottom))]",
                )}
            >
                {sidebar && <div className="hidden shrink-0 lg:flex">{sidebar}</div>}
                <main
                    className={cn(
                        "relative flex min-w-0 flex-1 flex-col overflow-hidden border-line-secondary bg-panel",
                        sidebar && "lg:border-l",
                        !scrollsInside && "max-md:overflow-visible",
                        panelClassName,
                    )}
                >
                    {children}
                </main>
                {bottomNav}
            </div>
        </ShellDrawerProvider>
    )
}

type AppShellProps = Pick<SidebarProps, "workspace" | "user" | "onSignOut" | "showWorkspaceMenu"> & {
    workspaces: readonly PaletteWorkspace[]
    /** The phone bottom bar; a route with `hidesBottomNav` drops it. */
    bottomNav?: ReactNode
    sidebarNav?: ReactNode
    panelClassName?: string
    /** The page takes the whole window, without the sidebar. */
    isZen?: boolean
    children: ReactNode
}

export function AppShell({
    workspace,
    workspaces,
    user,
    onSignOut,
    showWorkspaceMenu,
    bottomNav,
    sidebarNav,
    panelClassName,
    isZen,
    children,
}: AppShellProps) {
    const [collapsed, setCollapsed] = useState(false)
    const toggleCollapsed = useCallback(() => setCollapsed((c) => !c), [])
    const isMobile = useIsMobile()
    const hidesBottomNav = useMatches({ select: (matches) => matches.some((match) => match.staticData.hidesBottomNav) })
    const sidebarProps = { workspace, workspaces, user, onSignOut, showWorkspaceMenu, children: sidebarNav }
    return (
        <AppFrame
            panelClassName={panelClassName}
            drawerSidebar={<Sidebar {...sidebarProps} drawer />}
            bottomNav={isMobile && !hidesBottomNav && bottomNav}
            sidebar={
                isZen ? undefined : collapsed ? (
                    <div className="flex w-10 shrink-0 flex-col items-center pt-3">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Expand sidebar"
                            title="Expand sidebar"
                            onClick={toggleCollapsed}
                            className="text-fg-tertiary hover:text-fg-primary"
                        >
                            <PanelLeftOpen />
                        </Button>
                    </div>
                ) : (
                    <Sidebar {...sidebarProps} onCollapse={toggleCollapsed} />
                )
            }
        >
            {children}
            <ShellCommands workspaces={workspaces} toggleCollapsed={isZen ? undefined : toggleCollapsed} />
            <AppLocationRecorder />
        </AppFrame>
    )
}

type ShellCommandsProps = { workspaces: readonly PaletteWorkspace[]; toggleCollapsed?: () => void }

function ShellCommands({ workspaces, toggleCollapsed }: ShellCommandsProps) {
    const { toggle, isDocked } = useShellDrawer()
    usePageCommandContext({ shell: { workspaces, toggleSidebar: isDocked ? toggleCollapsed : toggle } }, "shell")
    return null
}

export type MobileNavProps = {
    workspace: string
    projectKeys: readonly string[]
    isLoadingProjects: boolean
    routeProjectKey?: string
}

export function MobileNav({ workspace, projectKeys, isLoadingProjects, routeProjectKey }: MobileNavProps) {
    const runCommandById = useRunCommand()
    const tab = useLocation({ select: (l) => tabOf(l.pathname) })
    const createCommand = useMatches({ select: (matches) => matches.at(-1)?.staticData.createCommand })
    const canCreate = useIsCommandAvailable(createCommand)
    const [lastProjectKey, setLastProjectKey] = useState(routeProjectKey)
    if (routeProjectKey && routeProjectKey !== lastProjectKey) setLastProjectKey(routeProjectKey)

    const issuesProjectKey = lastProjectKey && projectKeys.includes(lastProjectKey) ? lastProjectKey : projectKeys[0]
    // Creating on an unresolved or missing project would fall back to the wiki.
    const isProjectMissing = routeProjectKey !== undefined && !projectKeys.includes(routeProjectKey)
    const tabs = [
        { id: "overview", label: "Overview", icon: <LayoutGrid />, run: () => runCommandById("go-home") },
        {
            id: "issues",
            label: "Issues",
            icon: <CircleDot />,
            run: () =>
                issuesProjectKey
                    ? runCommandById("go-project-issues", { projectKey: issuesProjectKey })
                    : runCommandById("go-home"),
        },
        { id: "pages", label: "Pages", icon: <BookOpen />, run: () => runCommandById("go-wiki") },
        { id: "sessions", label: "Sessions", icon: <MessagesSquare />, run: () => runCommandById("go-sessions") },
        { id: "more", label: "More", icon: <Menu /> },
    ]
    const items = tabs.map(({ run, ...item }) => ({
        ...item,
        render: run ? (
            <button type="button" disabled={item.id === "issues" && isLoadingProjects} onClick={run} />
        ) : (
            <Link to="/$workspace/more" params={{ workspace }} />
        ),
        isCurrent: item.id === tab,
    }))

    return (
        <BottomNav
            items={items}
            action={
                createCommand &&
                canCreate &&
                !isProjectMissing && (
                    <CommandButton
                        commandId={createCommand}
                        className="size-header rounded-full shadow-medium [&_svg]:size-5"
                    >
                        <Plus />
                    </CommandButton>
                )
            }
        />
    )
}

function AppLocationRecorder() {
    const pathname = useLocation({ select: (l) => l.pathname })
    const href = useLocation({ select: (l) => l.href })
    useEffect(() => rememberAppHref(pathname, href), [pathname, href])
    return null
}
