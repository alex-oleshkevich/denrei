import preview from "../../../.storybook/preview"
import { FavoritePages } from "./FavoritePages"
import { LONG_PAGE_TITLE, samplePage } from "./pages-sample"

const meta = preview.meta({
    component: FavoritePages,
    title: "Blocks/Pages/Favorite pages",
    args: {
        workspace: "acme",
        pages: [
            samplePage(1, { title: "Release checklist", icon: "📦" }),
            samplePage(2, { title: "Runbook", icon: "📘" }),
        ],
    },
    decorators: [
        (Story) => (
            <div className="w-[212px] bg-frame p-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Empty = meta.story({
    args: { pages: [] },
})

export const LongTitle = meta.story({
    args: { pages: [samplePage(1, { title: LONG_PAGE_TITLE, icon: "📦" }), samplePage(2, { title: "" })] },
})
