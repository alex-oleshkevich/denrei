import { SearchField } from "@denrei/kit/components/app/search-field"
import { cn } from "@denrei/kit/lib/utils"
import { Link, useNavigate } from "@tanstack/react-router"
import { Bot, Building2, ChevronLeft, Code, Server, Tag, UserRound, Users } from "lucide-react"
import { memo, type ReactNode, useDeferredValue, useState } from "react"
import { appReturnHref } from "./app-return"
import { navItemClass } from "./sidebar-nav"

const settingsGroups = [
    { label: "Personal", items: [{ to: "/$workspace/settings/profile", label: "Profile", icon: UserRound }] },
    { label: "Issues", items: [{ to: "/$workspace/settings/labels", label: "Labels", icon: Tag }] },
    {
        label: "Administration",
        items: [
            { to: "/$workspace/settings/workspace", label: "Workspace", icon: Building2 },
            { to: "/$workspace/settings/members", label: "Members", icon: Users },
            { to: "/$workspace/settings/agents", label: "Agents", icon: Bot },
            { to: "/$workspace/settings/runners", label: "Runners", icon: Server },
            { to: "/$workspace/settings/api-keys", label: "API keys", icon: Code },
        ],
    },
] as const

type ProjectLinks = (query: string) => ReactNode[]

export function SettingsPage({ wide, children }: { wide?: boolean; children: ReactNode }) {
    return (
        <div className="@container/panel relative min-h-0 flex-1 overflow-auto">
            <div
                className={cn(
                    "mx-auto w-full @xl/panel:px-6 px-4 pt-14 pb-20",
                    wide ? "max-w-[1040px] @3xl/panel:px-12" : "max-w-[688px]",
                )}
            >
                {children}
            </div>
        </div>
    )
}

const groupLabelClass = "flex h-item items-center px-2.5 font-medium text-fg-tertiary text-ui"

type SettingsNavProps = { workspace: string; projectLinks: ProjectLinks }

export const SettingsNav = memo(function SettingsNav({ workspace, projectLinks }: SettingsNavProps) {
    const [query, setQuery] = useState("")
    const q = useDeferredValue(query.trim().toLowerCase())
    const navigate = useNavigate()
    const projects = projectLinks(q)
    return (
        <>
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
        </>
    )
})
