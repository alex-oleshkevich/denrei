import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LONG_PAGE_TITLE } from "./pages-sample"
import { Subpages } from "./Subpages"

const pages = [
    { page_id: "01900000-0000-7000-8000-000000000022", title: "On-call", icon: "🚨" },
    { page_id: "01900000-0000-7000-8000-000000000023", title: "SSO rollout", icon: "🗝️" },
    { page_id: "01900000-0000-7000-8000-000000000025", title: "Untitled draft", icon: null },
]

const meta = preview.meta({
    title: "Blocks/Pages/Subpages",
    component: Subpages,
    args: { workspace: "acme", pages, onAdd: fn() },
    decorators: [
        (Story) => (
            <div className="group/title w-full max-w-xl p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: /On-call/ })).toHaveAttribute(
            "href",
            expect.stringMatching(/^\/acme\/pages\/on-call-/),
        )
        await expect(canvas.getByRole("link", { name: /SSO rollout/ })).toBeVisible()
    },
})

export const AddSubpage = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add subpage" }))
        await expect(args.onAdd).toHaveBeenCalledTimes(1)
    },
})

export const NoSubpagesShowsAddOnHover = meta.story({
    args: { pages: [] },
    play: async ({ canvas, userEvent }) => {
        const add = canvas.getByRole("button", { name: "Add subpage" })
        await expect(add.closest("nav")).toHaveClass("opacity-0")
        await userEvent.hover(add)
        await userEvent.tab()
        await expect(add).toBeInTheDocument()
    },
})

export const LongTitle = meta.story({
    args: { pages: pages.map((page, index) => (index === 0 ? { ...page, title: LONG_PAGE_TITLE } : page)) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(LONG_PAGE_TITLE)).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
