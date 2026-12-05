import { Link, useNavigate } from "@tanstack/react-router"
import { Building2, ChevronLeft, Code, UserRound, Users } from "lucide-react"
import { memo, type ReactNode, useDeferredValue, useState } from "react"
import { SearchField } from "@/components/app/search-field"
import { cn } from "@/lib/utils"
import { AppFrame } from "./AppShell"
import { appReturnHref } from "./app-return"
import { SidebarToggle } from "./shell-drawer"
import { navItemClass } from "./sidebar-nav"

const settingsGroups = [
    { label: "Personal", items: [{ to: "/$workspace/settings/profile", label: "Profile", icon: UserRound }] },
    {
        label: "Administration",
        items: [
            { to: "/$workspace/settings/workspace", label: "Workspace", icon: Building2 },
            { to: "/$workspace/settings/members", label: "Members", icon: Users },
            { to: "/$workspace/settings/api-tokens", label: "API tokens", icon: Code },
        ],
    },
] as const

type ProjectLinks = (query: string) => ReactNode[]

type SettingsLayoutProps = { workspace: string; projectLinks: ProjectLinks; children: ReactNode }

export function SettingsLayout({ workspace, projectLinks, children }: SettingsLayoutProps) {
    return (
        <AppFrame
            panelClassName="bg-settings-panel"
            sidebar={<SettingsNav workspace={workspace} projectLinks={projectLinks} />}
            drawerSidebar={<SettingsNav workspace={workspace} projectLinks={projectLinks} drawer />}
        >
            <SidebarToggle className="absolute top-2.5 right-3 z-10" />
            {children}
        </AppFrame>
    )
}

export function SettingsPage({ children }: { children: ReactNode }) {
    return (
        <div className="@container/panel relative min-h-0 flex-1 overflow-auto">
            <div className="mx-auto w-full max-w-[688px] @xl/panel:px-6 px-4 pt-14 pb-20">{children}</div>
        </div>
    )
}

const groupLabelClass = "flex h-item items-center px-2.5 font-medium text-fg-tertiary text-ui"

type SettingsNavProps = {
    workspace: string
    projectLinks: ProjectLinks
    drawer?: boolean
}

const SettingsNav = memo(function SettingsNav({ workspace, projectLinks, drawer }: SettingsNavProps) {
    const [query, setQuery] = useState("")
    const q = useDeferredValue(query.trim().toLowerCase())
    const navigate = useNavigate()
    const projects = projectLinks(q)
    return (
        <aside
            aria-label="Settings sidebar"
            className={cn("flex shrink-0 flex-col px-2 pt-2 pb-3", drawer ? "h-full w-full" : "w-[220px]")}
        >
            <a
                href={appReturnHref(workspace)}
                onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    void navigate({ href: appReturnHref(workspace) })
                }}
                className={cn(navItemClass, "w-fit pr-2.5 text-fg-secondary")}
            >
                <ChevronLeft /> Back to app
            </a>
            <SearchField
                className="mt-1.5"
                value={query}
                onValueChange={setQuery}
                label="Search settings"
                placeholder="Search…"
            />
            <nav aria-label="Settings" className="-mx-2 mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
                {settingsGroups.map((g) => {
                    const items = q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items
                    if (!items.length) return null
                    return (
                        <div key={g.label} className="mt-2.5 flex flex-col gap-px first:mt-0">
                            <h2 className={groupLabelClass}>{g.label}</h2>
                            {items.map((i) => (
                                <Link key={i.to} to={i.to} params={{ workspace }} className={navItemClass}>
                                    <i.icon />
                                    {i.label}
                                </Link>
                            ))}
                        </div>
                    )
                })}
                {projects.length > 0 && (
                    <div className="mt-2.5 flex flex-col gap-px">
                        <h2 className={groupLabelClass}>Projects</h2>
                        {projects}
                    </div>
                )}
            </nav>
        </aside>
    )
})
