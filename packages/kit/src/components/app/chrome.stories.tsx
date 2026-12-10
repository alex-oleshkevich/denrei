import { Inbox, ListFilter, MoreHorizontal, PanelLeft, Plus, Star } from "lucide-react"
import { expect, within } from "storybook/test"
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
    // biome-ignore lint/a11y/useAnchorContent: the breadcrumb renders the label inside the link
    { id: "project", label: "Mobile app", render: <a href="#project" /> },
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
    play: async ({ canvas }) => {
        const parent = canvas.getByRole("link", { name: "Mobile app" })
        const label = parent.querySelector("span.truncate") as HTMLElement
        await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth)
    },
})

const deepCrumbs = [
    "Mobile app",
    "Pages",
    "Level 1 page with a very long descriptive title that cannot fit on one line of the menu",
    "Level 2 page with a long descriptive title",
    "Level 3 page with a long descriptive title",
    "Level 4 page with a long descriptive title",
].map((label, index, all) => ({
    id: label,
    label,
    // biome-ignore lint/a11y/useAnchorContent: the breadcrumb renders the label inside the link
    ...(index < all.length - 1 && { render: <a href={`#${index}`} /> }),
}))

export const BreadcrumbsDeep = meta.story({
    render: () => <ViewHeader title={<Breadcrumb items={deepCrumbs} />} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getAllByRole("button", { name: "Show hidden breadcrumbs" })[0] as HTMLElement)
        const item = await within(document.body).findByRole("menuitem", { name: /Level 1/ })
        await expect(item).toBeVisible()
        const label = item.querySelector("span[title]") as HTMLElement
        await expect(label).toHaveAttribute("title", deepCrumbs[2]?.label)
        await expect(label.getBoundingClientRect().height).toBeLessThan(
            Number.parseFloat(getComputedStyle(label).lineHeight) * 1.5,
        )
    },
})

export const BreadcrumbsDeepNarrow = meta.story({
    ...BreadcrumbsDeep.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const longTitleCrumbs = [
    { id: "project", label: "Mobile app" },
    { id: "pages", label: "Pages" },
    { id: "parent", label: "P".repeat(255) },
    { id: "page", label: "L".repeat(255) },
].map((crumb, index, all) => ({
    ...crumb,
    // biome-ignore lint/a11y/useAnchorContent: the breadcrumb renders the label inside the link
    ...(index < all.length - 1 && { render: <a href={`#${index}`} /> }),
}))

export const BreadcrumbsLongTitles = meta.story({
    render: () => <ViewHeader title={<Breadcrumb items={longTitleCrumbs} />} />,
    play: async ({ canvas }) => {
        const pages = canvas.getByRole("link", { name: "Pages" })
        await expect(pages.scrollWidth).toBeLessThanOrEqual(pages.clientWidth)
        await expect(pages.clientWidth).toBeGreaterThan(30)
    },
})

export const BreadcrumbsLongTitlesNarrow = meta.story({
    ...BreadcrumbsLongTitles.input,
    play: undefined,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const withHeaderActions = (labels: string[]) =>
    labels.map((label, index, all) => ({
        id: label,
        label,
        // biome-ignore lint/a11y/useAnchorContent: the breadcrumb renders the label inside the link
        ...(index < all.length - 1 && { render: <a href={`#${index}`} /> }),
    }))

const narrowHeader = (labels: string[]) => (
    <div className="flex">
        <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
            <PanelLeft />
        </Button>
        <div className="min-w-0 flex-1">
            <ViewHeader
                title={<Breadcrumb items={withHeaderActions(labels)} />}
                actions={
                    <>
                        <Button variant="ghost" size="icon-sm" aria-label="Favorite">
                            <Star />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Go to page">
                            <Inbox />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Actions">
                            <MoreHorizontal />
                        </Button>
                    </>
                }
            />
        </div>
    </div>
)

const playNarrowFits = async ({ canvas }: { canvas: ReturnType<typeof within> }) => {
    const list = canvas.getByRole("navigation", { name: "Breadcrumb" }).querySelector("ol") as HTMLElement
    await expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth)
    const current = list.querySelector("[aria-current=page] .truncate") as HTMLElement
    await expect(current.clientWidth).toBeGreaterThan(30)
}

export const BreadcrumbsHeaderLongNarrow = meta.story({
    render: () =>
        narrowHeader([
            "Mobile app",
            "Pages",
            "Level 3 page with a long descriptive title",
            "Level 4 page with a long descriptive title",
            "Level five with a fairly long title to test crumbs",
        ]),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async (context) => {
        await playNarrowFits(context)
        const back = context.canvas.getByRole("link", { name: "Back to Level 4 page with a long descriptive title" })
        await expect(back).toHaveAttribute("href", "#3")
        const current = context.canvas.getByText("Level five with a fairly long title to test crumbs")
        await expect(current.scrollWidth).toBeGreaterThan(current.clientWidth)
        await expect(getComputedStyle(current).textOverflow).toBe("ellipsis")
    },
})

export const BreadcrumbsHeaderShortNarrow = meta.story({
    render: () => narrowHeader(["Mobile app", "Pages", "Wide", "Wide page"]),
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: playNarrowFits,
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
