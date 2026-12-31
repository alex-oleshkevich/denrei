import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { RowMenuItems } from "@denrei/kit/components/app/row-menu"
import { Button, buttonVariants } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { cn } from "@denrei/kit/lib/utils"
import { useTheme } from "@denrei/kit/theme"
import { Link, useNavigate } from "@tanstack/react-router"
import { Check, ChevronDown, LogOut, Moon, PanelLeftClose, Plug, Search, Settings, Sun, UserRound } from "lucide-react"
import { memo, type ReactNode } from "react"
import { commandActions, openOverlay } from "@/commands"
import { useInstallApp } from "@/pwa/install"
import { NavLink, navItemClass, primaryLinks } from "./sidebar-nav"

const iconButtonClass = "size-control text-fg-tertiary hover:text-fg-primary"

type WorkspaceSummary = { name: string; slug: string }

export type SidebarProps = {
    workspace: WorkspaceSummary
    workspaces: readonly WorkspaceSummary[]
    user: { user_id: string; name: string }
    onSignOut?: () => void
    onCollapse?: () => void
    drawer?: boolean
    showWorkspaceMenu?: boolean
    children?: ReactNode
}

export const Sidebar = memo(function Sidebar({
    workspace,
    workspaces,
    user,
    onSignOut,
    onCollapse,
    drawer,
    showWorkspaceMenu = true,
    children,
}: SidebarProps) {
    return (
        <aside
            aria-label="Sidebar"
            className={cn("flex shrink-0 flex-col px-2.5 pt-0.5 pb-3", drawer ? "h-full w-full" : "w-sidebar")}
        >
            {showWorkspaceMenu && (
                <div className="flex h-toolbar items-center gap-2 pr-2">
                    <WorkspaceMenu workspace={workspace} workspaces={workspaces} onSignOut={onSignOut} />
                </div>
            )}

            <div className={cn("flex min-h-0 flex-1 flex-col", showWorkspaceMenu && "mt-2")}>{children}</div>

            {drawer && (
                <button type="button" onClick={() => openOverlay("command")} className={cn(navItemClass, "mt-2")}>
                    <Search />
                    <span className="truncate">Command menu</span>
                </button>
            )}

            <Link to="/$workspace/connect" params={{ workspace: workspace.slug }} className={cn(navItemClass, "mt-2")}>
                <Plug />
                <span className="truncate">Connect an agent</span>
            </Link>

            <SidebarFooter
                workspace={workspace}
                user={user}
                onSignOut={onSignOut}
                onCollapse={drawer ? undefined : onCollapse}
            />
        </aside>
    )
})

type WorkspaceNavProps = { workspace: string; children?: ReactNode }

export function WorkspaceNav({ workspace, children }: WorkspaceNavProps) {
    return (
        <nav aria-label="Workspace" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="flex flex-col gap-px">
                {primaryLinks.map((l) => (
                    <NavLink key={l.to} to={l.to} params={{ workspace }} fuzzy={l.fuzzy}>
                        <l.icon />
                        <span className="truncate">{l.label}</span>
                    </NavLink>
                ))}
            </div>
            {children}
        </nav>
    )
}

type WorkspaceMenuProps = Pick<SidebarProps, "workspace" | "workspaces" | "onSignOut">

function WorkspaceMenu({ workspace, workspaces, onSignOut }: WorkspaceMenuProps) {
    const navigate = useNavigate()
    const installApp = useInstallApp()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <button
                        type="button"
                        className="press-row flex h-nav min-w-0 items-center gap-2.5 rounded-[7px] px-2.5 font-[550] text-fg-primary text-ui tracking-[-0.1px] outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus"
                    />
                }
            >
                <span className="grid size-[18px] shrink-0 place-items-center rounded-sm bg-brand font-bold text-brand-foreground text-glyph-xs">
                    {workspace.name.charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{workspace.name}</span>
                <ChevronDown className="size-3 shrink-0 text-fg-tertiary" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-78 max-w-[calc(100vw-1rem)]">
                <DropdownMenuItem
                    onClick={() =>
                        navigate({ to: "/$workspace/settings/workspace", params: { workspace: workspace.slug } })
                    }
                >
                    Workspace settings
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() =>
                        navigate({ to: "/$workspace/settings/members", params: { workspace: workspace.slug } })
                    }
                >
                    Members
                </DropdownMenuItem>
                <RowMenuItems actions={commandActions(["install-app"], { installApp })} onChoose={() => undefined} />
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
                    {workspaces.map((w) => (
                        <DropdownMenuItem
                            key={w.slug}
                            onClick={() => navigate({ to: "/$workspace/", params: { workspace: w.slug } })}
                        >
                            <span className="grid size-4 place-items-center rounded-sm bg-brand font-bold text-brand-foreground text-glyph-xs">
                                {w.name.charAt(0).toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{w.name}</span>
                            {w.slug === workspace.slug && <Check className="ml-auto" />}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuItem onClick={() => navigate({ to: "/new" })}>Create workspace</DropdownMenuItem>
                {onSignOut && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={onSignOut}>Log out</DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

type SidebarFooterProps = Pick<SidebarProps, "workspace" | "user" | "onSignOut" | "onCollapse">

function SidebarFooter({ workspace, user, onSignOut, onCollapse }: SidebarFooterProps) {
    const navigate = useNavigate()
    const { resolvedTheme, setTheme } = useTheme()
    const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark")
    return (
        <div className="flex items-center gap-0.5 pl-1">
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <button
                            type="button"
                            className="press-row flex h-nav min-w-0 items-center gap-2.5 rounded-[7px] px-2.5 outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus"
                        />
                    }
                >
                    <Person person={{ name: user.name, hue: hueFor(user.user_id) }} size={20} />
                    <span className="truncate font-medium text-fg-tertiary text-ui">{user.name.split(" ")[0]}</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top">
                    <DropdownMenuItem
                        onClick={() =>
                            navigate({ to: "/$workspace/settings/profile", params: { workspace: workspace.slug } })
                        }
                    >
                        <UserRound /> Profile
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={toggleTheme}>
                        {resolvedTheme === "dark" ? <Sun /> : <Moon />}
                        {resolvedTheme === "dark" ? "Light theme" : "Dark theme"}
                    </DropdownMenuItem>
                    {onSignOut && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={onSignOut}>
                                <LogOut /> Log out
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            <span className="ml-auto flex items-center">
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Toggle theme"
                    title="Toggle theme"
                    onClick={toggleTheme}
                    className={iconButtonClass}
                >
                    {resolvedTheme === "dark" ? <Sun /> : <Moon />}
                </Button>
                <Link
                    to="/$workspace/settings"
                    params={{ workspace: workspace.slug }}
                    aria-label="Settings"
                    title="Settings"
                    className={cn(buttonVariants({ variant: "ghost", size: "icon" }), iconButtonClass)}
                >
                    <Settings />
                </Link>
                {onCollapse && (
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Collapse sidebar"
                        title="Collapse sidebar"
                        onClick={onCollapse}
                        className={iconButtonClass}
                    >
                        <PanelLeftClose />
                    </Button>
                )}
            </span>
        </div>
    )
}
