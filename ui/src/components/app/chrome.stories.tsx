import { Inbox, Plus } from "lucide-react"
import { expect } from "storybook/test"
import { Button } from "@/components/ui/button"
import preview from "../../../.storybook/preview"
import { Breadcrumb, EmptyState, ViewHeader } from "./chrome"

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
