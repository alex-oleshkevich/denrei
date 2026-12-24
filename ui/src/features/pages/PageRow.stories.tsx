import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageRow, TrashedPageRow } from "./PageRow"
import { LONG_PAGE_TITLE, samplePage, sampleTrashedPages } from "./pages-sample"

const [trashed] = sampleTrashedPages as [(typeof sampleTrashedPages)[number]]
const page = samplePage(1, { title: "Release checklist", icon: "📦" })

const meta = preview.meta({
    title: "Blocks/Pages/PageRow",
    component: PageRow,
    args: { page, workspace: "acme" },
    decorators: [
        (Story) => (
            <div className="@container/panel max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Nested = meta.story({
    args: { depth: 2, hasChildren: true, expanded: true, onToggleExpand: fn(), onAddSubpage: fn() },
})

export const WithRowMenu = meta.story({
    args: {
        getActions: () => [
            { id: "copy", label: "Copy link", onSelect: fn() },
            { id: "trash", label: "Move to trash", destructive: true, onSelect: fn() },
        ],
    },
})

export const WithParentPath = meta.story({
    args: { parentPath: "Mobile handbook › SSO rollout" },
})

export const Dragging = meta.story({
    args: { dragging: true, dragHandle: {} },
})

export const DropInside = meta.story({
    args: { dropZone: "inside" },
})

export const DropBefore = meta.story({
    args: { dropZone: "before", depth: 1 },
})

export const DropAfter = meta.story({
    args: { dropZone: "after", depth: 1 },
    globals: { theme: "dark" },
})

export const WithoutIconOrTitle = meta.story({
    args: { page: samplePage(2, { title: "" }) },
})

export const LongTitle = meta.story({
    args: { page: samplePage(3, { title: LONG_PAGE_TITLE, icon: "🚀" }) },
})

export const Trashed = meta.story({
    render: () => <TrashedPageRow page={trashed} onRestore={fn()} onDeleteForever={fn()} />,
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: WithRowMenu.input.args,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
