import { Inbox, ListFilter, Plus } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { Breadcrumb, EmptyState, Toolbar, ViewHeader } from "./chrome"

const meta = preview.meta({
    component: EmptyState,
    title: "Layout/Chrome",
    tags: ["autodocs"],
    args: {
        icon: <Inbox />,
        title: "Nothing here yet",
        description: "Notifications that need your attention will show up here.",
    },
})

export const Empty = meta.story()

export const Header = meta.story({
    render: (args) => (
        <div className="flex h-[400px] flex-col">
            <ViewHeader title="Inbox" />
            <EmptyState {...args} />
        </div>
    ),
})

export const WithAction = meta.story({
    render: (args) => (
        <div className="flex h-[400px] flex-col">
            <ViewHeader
                title="Issues"
                actions={
                    <Button>
                        <Plus /> New issue
                    </Button>
                }
            />
            <EmptyState
                {...args}
                action={
                    <Button>
                        <Plus /> New issue
                    </Button>
                }
            />
        </div>
    ),
})

const crumbs = [
    { id: "project", label: "Mobile app", render: <a href="#project">Mobile app</a> },
    { id: "issue", label: "MOB-12 Login button does nothing on Safari" },
]

export const Breadcrumbs = meta.story({
    render: () => <ViewHeader title={<Breadcrumb items={crumbs} />} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Mobile app" })).toBeVisible()
    },
})

export const BreadcrumbsNarrow = meta.story({
    render: () => <ViewHeader title={<Breadcrumb items={crumbs} />} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const toolbarTabs = (
    <div className="flex gap-1 text-fg-secondary text-ui">
        <span>Active</span>
        <span>Backlog</span>
    </div>
)

const toolbarFilter = (
    <Button variant="ghost" size="icon-sm" aria-label="Filters">
        <ListFilter />
    </Button>
)

export const ToolbarBoth = meta.story({
    render: () => <Toolbar left={toolbarTabs} right={toolbarFilter} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
        await expect(canvas.getByText("Active")).toBeVisible()
    },
})

export const ToolbarLeftOnly = meta.story({ render: () => <Toolbar left={toolbarTabs} /> })

export const ToolbarRightOnly = meta.story({ render: () => <Toolbar right={toolbarFilter} /> })

export const ToolbarDark = meta.story({ ...ToolbarBoth.input, globals: { theme: "dark" } })

export const ToolbarNarrow = meta.story({
    ...ToolbarBoth.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
