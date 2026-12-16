import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageList } from "./PageList"
import { movedPages } from "./page-tree"
import {
    LONG_PAGE_TITLE,
    manyPages,
    samplePage,
    samplePages,
    sampleTrashedPages,
    sampleTreePages,
} from "./pages-sample"

const meta = preview.meta({
    title: "Blocks/Pages/PageList",
    component: PageList,
    args: {
        pages: samplePages,
        isLoading: false,
        onRetry: fn(),
        query: "",
        isTrash: false,
        onClearFilters: fn(),
        onCreate: fn(),
        workspace: "acme",
        onRestore: fn(),
        onDeleteForever: fn(),
        onAddSubpage: fn(),
        onMovePage: fn(),
        onDuplicatePage: fn(),
        onTrashPage: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-full flex-col overflow-auto py-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Loading = meta.story({
    args: { pages: [], isLoading: true },
})

export const ErrorState = meta.story({
    args: { pages: [], error: new Error("The server did not answer.") },
})

export const Empty = meta.story({
    args: { pages: [] },
})

export const NoMatch = meta.story({
    args: { query: "zzz" },
})

export const SearchByTitle = meta.story({
    args: { query: "run" },
})

export const TrashRows = meta.story({
    args: { pages: sampleTrashedPages, isTrash: true },
})

export const DeleteForever = meta.story({
    args: { pages: sampleTrashedPages, isTrash: true },
})

export const TrashEmpty = meta.story({
    args: { pages: [], isTrash: true },
})

export const LongTitle = meta.story({
    args: { pages: [samplePage(1, { title: LONG_PAGE_TITLE, icon: "🚀" }), ...samplePages] },
})

export const ThousandPages = meta.story({
    args: { pages: manyPages },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Tree = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const Expanded = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const FlatWithPath = meta.story({
    args: { pages: sampleTreePages, nested: true, query: "sso" },
})

export const AddSubpage = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const MoveUp = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const MoveDown = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const DragReorder = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const DropInside = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const DropInsideExpandsTarget = meta.story({
    args: { nested: true },
    render: (args) => {
        const [pages, setPages] = useState(sampleTreePages)
        return (
            <PageList
                {...args}
                pages={pages}
                onMovePage={(page_id, move) => setPages((current) => movedPages(current, page_id, move))}
            />
        )
    },
})

export const DropBetweenRowsUnderOtherParent = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const DropOnOwnDescendantRefused = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const AutoExpandOnHover = meta.story({
    args: { pages: sampleTreePages, nested: true },
})

export const PerfToggleExpand = meta.story({
    tags: ["perf", "!dev"],
    args: { pages: sampleTreePages, nested: true },
})

export const PerfDragOver = meta.story({
    tags: ["perf", "!dev"],
    args: { pages: sampleTreePages, nested: true },
})

export const TreeDark = meta.story({
    args: { pages: sampleTreePages, nested: true },
    globals: { theme: "dark" },
})

export const TreeMobile = meta.story({
    args: { pages: sampleTreePages, nested: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const DragInProgress = meta.story({
    args: { pages: sampleTreePages, nested: true },
})
