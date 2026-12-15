import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { useLocation } from "@tanstack/react-router"
import { PanelLeftOpen } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { rememberAppHref } from "./app-return"
import { Sidebar, type SidebarProps } from "./Sidebar"
import { ShellDrawerProvider } from "./shell-drawer"

type AppFrameProps = {
    sidebar: ReactNode
    drawerSidebar: ReactNode
    panelClassName?: string
    children: ReactNode
}

export function AppFrame({ sidebar, drawerSidebar, panelClassName, children }: AppFrameProps) {
    return (
        <ShellDrawerProvider drawer={drawerSidebar}>
            <div className="@container/shell flex h-svh bg-frame">
                <div className="hidden shrink-0 lg:flex">{sidebar}</div>
                <main
                    className={cn(
                        "relative my-2 mr-2 ml-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-[0.8px] border-line-primary bg-panel lg:ml-0",
                        panelClassName,
                    )}
                >
                    {children}
                </main>
            </div>
        </ShellDrawerProvider>
    )
}

type AppShellProps = Pick<SidebarProps, "workspace" | "workspaces" | "user" | "onSignOut" | "showWorkspaceMenu"> & {
    sidebarNav?: ReactNode
    panelClassName?: string
    children: ReactNode
}

export function AppShell({
    workspace,
    workspaces,
    user,
    onSignOut,
    showWorkspaceMenu,
    sidebarNav,
    panelClassName,
    children,
}: AppShellProps) {
    const [collapsed, setCollapsed] = useState(false)
    const toggleSidebar = useCallback(() => setCollapsed((c) => !c), [])
    usePageCommandContext({ shell: { workspaces, toggleSidebar } }, "shell")
    const sidebarProps = { workspace, workspaces, user, onSignOut, showWorkspaceMenu, children: sidebarNav }
    return (
        <AppFrame
            panelClassName={panelClassName}
            drawerSidebar={<Sidebar {...sidebarProps} drawer />}
            sidebar={
                collapsed ? (
                    <div className="flex w-10 shrink-0 flex-col items-center pt-3">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Expand sidebar"
                            title="Expand sidebar"
                            onClick={toggleSidebar}
                            className="text-fg-tertiary hover:text-fg-primary"
                        >
                            <PanelLeftOpen />
                        </Button>
                    </div>
                ) : (
                    <Sidebar {...sidebarProps} onCollapse={toggleSidebar} />
                )
            }
        >
            {children}
            <AppLocationRecorder />
        </AppFrame>
    )
}

function AppLocationRecorder() {
    const pathname = useLocation({ select: (l) => l.pathname })
    const href = useLocation({ select: (l) => l.href })
    useEffect(() => rememberAppHref(pathname, href), [pathname, href])
    return null
}
