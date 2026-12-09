import { expect, waitFor } from "storybook/test"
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
            samplePage(3, { title: "Overview", home: "MOB", is_index: true }),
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Favorites" })).toBeVisible()
        const links = await canvas.findAllByRole("link")
        await expect(links.map((link) => link.getAttribute("href"))).toEqual([
            "/acme/pages/release-checklist-01900000-0000-7000-8000-000000000001",
            "/acme/pages/runbook-01900000-0000-7000-8000-000000000002",
            "/acme/projects/MOB/pages",
        ])
    },
})

export const Empty = meta.story({
    args: { pages: [] },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.queryByRole("heading")).toBeNull())
    },
})

export const LongTitle = meta.story({
    args: { pages: [samplePage(1, { title: LONG_PAGE_TITLE, icon: "📦" }), samplePage(2, { title: "" })] },
})
