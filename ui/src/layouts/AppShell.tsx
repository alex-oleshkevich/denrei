import { useLocation } from "@tanstack/react-router"
import { PanelLeftOpen } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { rememberAppHref } from "./app-return"
import { Sidebar, type SidebarProps } from "./Sidebar"
import { ShellDrawerProvider } from "./shell-drawer"

type AppFrameProps = {
    sidebar: ReactNode
    drawerSidebar: ReactNode
    panelClassName?: string
    children: ReactNode
}

/**
 * Window chrome shared by the app and settings: a navigation column on `bg-frame` and the content as an inset panel
 * (`bg-panel` unless `panelClassName` says otherwise). The root is the `@container/shell`. From `lg` up `sidebar` is
 * docked; below it `drawerSidebar` opens in a left drawer (`SidebarToggle`).
 */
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

type AppShellProps = Pick<SidebarProps, "workspace" | "workspaces" | "user" | "onSignOut"> & { children: ReactNode }

/** Workspace shell: collapsible sidebar + inset content panel. */
export function AppShell({ workspace, workspaces, user, onSignOut, children }: AppShellProps) {
    const [collapsed, setCollapsed] = useState(false)
    const toggleSidebar = useCallback(() => setCollapsed((c) => !c), [])
    const sidebarProps = { workspace, workspaces, user, onSignOut }
    return (
        <AppFrame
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

/** Remembers the app location so leaving settings returns there; isolated so only it re-renders per navigation. */
function AppLocationRecorder() {
    const pathname = useLocation({ select: (l) => l.pathname })
    const href = useLocation({ select: (l) => l.href })
    useEffect(() => rememberAppHref(pathname, href), [pathname, href])
    return null
}
