import { Inbox, ListFilter, MoreHorizontal, PanelLeft, Plus, Search, Star } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { Breadcrumb, EmptyState, TitleHeader, Toolbar, ViewHeader } from "./chrome"
import { SearchField } from "./search-field"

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
})

export const BreadcrumbsNarrow = meta.story({
    render: () => <ViewHeader title={<Breadcrumb items={crumbs} />} />,
    globals: { viewport: { value: "mobile1", isRotated: false } },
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
})

export const BreadcrumbsLongTitlesNarrow = meta.story({
    ...BreadcrumbsLongTitles.input,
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
})

export const BreadcrumbsHeaderShortNarrow = meta.story({
    render: () => narrowHeader(["Mobile app", "Pages", "Wide", "Wide page"]),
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
})

export const ToolbarLeftOnly = meta.story({ render: () => <Toolbar left={toolbarTabs} /> })

export const ToolbarRightOnly = meta.story({ render: () => <Toolbar right={toolbarFilter} /> })

export const ToolbarSearch = meta.story({
    render: () => (
        <Toolbar
            left={toolbarTabs}
            search={<SearchField label="Search" value="" onValueChange={() => {}} className="md:w-48" />}
            right={toolbarFilter}
        />
    ),
})

export const ToolbarSearchNarrow = meta.story({
    ...ToolbarSearch.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const ToolbarDark = meta.story({ ...ToolbarBoth.input, globals: { theme: "dark" } })

export const ToolbarNarrow = meta.story({
    ...ToolbarBoth.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const titleActions = (
    <>
        <Button variant="ghost" size="icon" aria-label="Actions">
            <MoreHorizontal />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Search">
            <Search />
        </Button>
    </>
)

const mobile = { viewport: { value: "mobile1", isRotated: false } }

// biome-ignore lint/a11y/useAnchorContent: the back button renders its icon inside the link
const backLink = <a href="#folder" />

export const Title = meta.story({
    render: () => <TitleHeader title="Quarterly plan" back={backLink} backLabel="Documents" actions={titleActions} />,
    globals: mobile,
})

export const TitleTopLevel = meta.story({
    render: () => <TitleHeader title="Inbox" actions={titleActions} />,
    globals: mobile,
})

export const TitleLong = meta.story({
    render: () => <TitleHeader title={"L".repeat(255)} back={backLink} backLabel="Documents" actions={titleActions} />,
    globals: mobile,
})

export const TitleLoading = meta.story({
    render: () => (
        <TitleHeader
            title={<Skeleton className="h-3 w-40" />}
            back={backLink}
            backLabel="Documents"
            actions={titleActions}
        />
    ),
    globals: mobile,
})

export const TitleDark = meta.story({ ...Title.input, globals: { ...mobile, theme: "dark" } })
