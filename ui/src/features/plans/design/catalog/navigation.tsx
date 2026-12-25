import { Breadcrumb } from "@denrei/kit/components/app/chrome"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronsRight, Ellipsis, PanelBottom, PanelLeft, PanelTop } from "lucide-react"
import { navActiveClass, navItemClass } from "@/layouts/sidebar-nav"
import { column, defineEntry, flag, icon, list, marked, number, row, text } from "./catalog-types"
import { NamedIcon } from "./icons"

const MAX_ITEMS = 8
const ignoreChange = () => undefined

export const navigationEntries = [
    defineEntry({
        type: "AppBar",
        label: "App bar",
        group: "Navigation",
        icon: PanelTop,
        keywords: "header top title toolbar",
        width: "fill",
        options: { title: text("Title", "Queued actions") },
        slots: [row("leading", "Left"), row("actions", "Right")],
        example: [
            { type: "IconButton", slot: "leading", props: { icon: "chevron-left", label: "Back" } },
            { type: "IconButton", slot: "actions" },
        ],
        render: ({ values, slots, root }) => (
            <header
                {...root}
                className="flex h-header shrink-0 items-center gap-2 border-line-secondary border-b bg-panel px-2"
            >
                {slots.leading && <div className="flex shrink-0 items-center gap-1">{slots.leading}</div>}
                <h1 className="min-w-0 flex-1 truncate px-1 font-medium text-fg-primary text-heading">
                    {values.title}
                </h1>
                {slots.actions && <div className="flex shrink-0 items-center gap-1">{slots.actions}</div>}
            </header>
        ),
    }),
    defineEntry({
        type: "BottomBar",
        label: "Bottom bar",
        group: "Navigation",
        icon: PanelBottom,
        keywords: "footer tab bar actions",
        width: "fill",
        options: {},
        slots: [marked(row("children", "Content"))],
        example: [
            { type: "BottomBarItem", props: { icon: "truck", label: "Route", active: true } },
            { type: "BottomBarItem", props: { icon: "list", label: "Queue" } },
            { type: "BottomBarItem", props: { icon: "user", label: "Me" } },
        ],
        render: ({ slots, root }) => (
            <nav
                {...root}
                className="mt-auto flex min-h-14 shrink-0 items-center justify-around gap-2 border-line-secondary border-t bg-panel px-3 py-2"
            >
                {slots.children}
            </nav>
        ),
    }),
    defineEntry({
        type: "BottomBarItem",
        label: "Bottom bar item",
        group: "Navigation",
        icon: Ellipsis,
        keywords: "tab link",
        width: "fit",
        options: { label: text("Text", "Route"), icon: icon("Icon", "truck"), active: flag("Open") },
        render: ({ values, root }) => (
            <span
                {...root}
                className={cn(
                    "flex min-w-12 flex-col items-center gap-0.5 text-meta",
                    values.active ? "text-primary" : "text-fg-tertiary",
                )}
            >
                <NamedIcon name={values.icon} className="size-5" />
                {values.label}
            </span>
        ),
    }),
    defineEntry({
        type: "Sidebar",
        label: "Sidebar",
        group: "Navigation",
        icon: PanelLeft,
        keywords: "menu nav left",
        width: "fill",
        options: {},
        slots: [marked(column("children", "Content"))],
        example: [
            { type: "SidebarItem", props: { icon: "inbox", label: "Inbox", active: true } },
            { type: "SidebarItem", props: { icon: "truck", label: "Couriers" } },
            { type: "SidebarItem", props: { icon: "chart", label: "Reports" } },
        ],
        render: ({ slots, root }) => (
            <nav {...root} className="flex w-sidebar shrink-0 flex-col gap-px self-stretch bg-frame p-2.5">
                {slots.children}
            </nav>
        ),
    }),
    defineEntry({
        type: "SidebarItem",
        label: "Sidebar item",
        group: "Navigation",
        icon: PanelLeft,
        keywords: "nav link",
        width: "fill",
        options: { label: text("Text", "Inbox"), icon: icon("Icon", "inbox"), active: flag("Open") },
        render: ({ values, root }) => (
            <span {...root} className={cn(navItemClass, values.active && navActiveClass)}>
                <NamedIcon name={values.icon} />
                <span className="truncate">{values.label}</span>
            </span>
        ),
    }),
    defineEntry({
        type: "Tabs",
        label: "Tabs",
        group: "Navigation",
        icon: Ellipsis,
        keywords: "segmented views switch",
        width: "fill",
        options: {
            items: list("Tabs", ["Waiting", "Sent", "Failed"], "One tab on each line"),
            current: number("Open tab", 1, MAX_ITEMS),
        },
        render: ({ values, root }) => (
            <div {...root} className="min-w-0 overflow-hidden">
                <TabPills
                    aria-label="Tabs"
                    items={values.items.map((label, index) => ({ value: String(index + 1), label }))}
                    value={String(values.current)}
                    onChange={ignoreChange}
                />
            </div>
        ),
    }),
    defineEntry({
        type: "Breadcrumb",
        label: "Breadcrumb",
        group: "Navigation",
        icon: ChevronsRight,
        keywords: "path crumbs",
        width: "fill",
        options: { items: list("Steps", ["Couriers", "Mira Patel"], "One step on each line") },
        render: ({ values, root }) => (
            <div {...root} className="min-w-0">
                <Breadcrumb items={values.items.map((label) => ({ label }))} />
            </div>
        ),
    }),
]
