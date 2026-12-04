import { Link, useNavigate } from "@tanstack/react-router"
import {
    Check,
    ChevronDown,
    LogOut,
    Moon,
    PanelLeftClose,
    Settings,
    SquarePen,
    Sun,
    UserPlus,
    UserRound,
} from "lucide-react"
import { memo } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useTheme } from "@/theme"
import { navItemClass, primaryLinks } from "./sidebar-nav"

const iconButtonClass = "size-control text-fg-tertiary hover:text-fg-primary"

type WorkspaceSummary = { name: string; slug: string }

export type SidebarProps = {
    workspace: WorkspaceSummary
    /** Every workspace the user belongs to, for the switcher. */
    workspaces: readonly WorkspaceSummary[]
    user: { name: string }
    /** Absent in none mode, where there is no session to end. */
    onSignOut?: () => void
    onCollapse?: () => void
    /** Full-width inside the shell drawer (no collapse button) instead of the 228px docked column. */
    drawer?: boolean
}

export const Sidebar = memo(function Sidebar({
    workspace,
    workspaces,
    user,
    onSignOut,
    onCollapse,
    drawer,
}: SidebarProps) {
    return (
        <aside
            aria-label="Sidebar"
            className={cn("flex shrink-0 flex-col px-2 pt-2 pb-3", drawer ? "h-full w-full" : "w-[228px]")}
        >
            <div className="flex h-toolbar items-center gap-2 pr-2">
                <WorkspaceMenu workspace={workspace} workspaces={workspaces} onSignOut={onSignOut} />
            </div>

            <nav aria-label="Workspace" className="mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto">
                <div className="flex flex-col gap-px">
                    {primaryLinks.map((l) => (
                        <Link key={l.to} to={l.to} params={{ workspace: workspace.slug }} className={navItemClass}>
                            <l.icon />
                            <span className="truncate">{l.label}</span>
                        </Link>
                    ))}
                </div>
            </nav>

            <SidebarFooter
                workspace={workspace}
                user={user}
                onSignOut={onSignOut}
                onCollapse={drawer ? undefined : onCollapse}
            />
        </aside>
    )
})

type WorkspaceMenuProps = Pick<SidebarProps, "workspace" | "workspaces" | "onSignOut">

function WorkspaceMenu({ workspace, workspaces, onSignOut }: WorkspaceMenuProps) {
    const navigate = useNavigate()
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger
                render={
                    <button
                        type="button"
                        className="flex h-item min-w-0 items-center gap-2.5 rounded-lg px-2.5 font-[550] text-fg-primary text-ui tracking-[-0.1px] outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus"
                    />
                }
            >
                <span className="grid size-[18px] shrink-0 place-items-center rounded-sm bg-brand font-bold text-brand-foreground text-glyph-xs">
                    {workspace.name.charAt(0).toUpperCase()}
                </span>
                <span className="truncate">{workspace.name}</span>
                <ChevronDown className="size-3 shrink-0 text-fg-tertiary" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
                <DropdownMenuItem
                    onClick={() =>
                        navigate({ to: "/$workspace/settings/workspace", params: { workspace: workspace.slug } })
                    }
                >
                    <Settings /> Workspace settings
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() =>
                        navigate({ to: "/$workspace/settings/members", params: { workspace: workspace.slug } })
                    }
                >
                    <UserPlus /> Invite and manage members
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
                    {workspaces.map((w) => (
                        <DropdownMenuItem
                            key={w.slug}
                            onClick={() => navigate({ to: "/$workspace", params: { workspace: w.slug } })}
                        >
                            <span className="grid size-4 place-items-center rounded-sm bg-brand font-bold text-brand-foreground text-glyph-xs">
                                {w.name.charAt(0).toUpperCase()}
                            </span>
                            {w.name}
                            {w.slug === workspace.slug && <Check className="ml-auto" />}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                <DropdownMenuItem onClick={() => navigate({ to: "/new" })}>
                    <SquarePen /> Create workspace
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
    )
}

type SidebarFooterProps = Pick<SidebarProps, "workspace" | "user" | "onSignOut" | "onCollapse">

function SidebarFooter({ workspace, user, onSignOut, onCollapse }: SidebarFooterProps) {
    const navigate = useNavigate()
    const { resolvedTheme, setTheme } = useTheme()
    const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark")
    return (
        <div className="mt-2 flex items-center gap-0.5 pl-1">
            <DropdownMenu modal={false}>
                <DropdownMenuTrigger
                    render={
                        <button
                            type="button"
                            className="flex h-item min-w-0 items-center gap-2.5 rounded-lg px-2.5 outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus"
                        />
                    }
                >
                    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-hue-indigo-solid font-semibold text-glyph-xs text-on-solid">
                        {user.name.charAt(0).toUpperCase()}
                    </span>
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
