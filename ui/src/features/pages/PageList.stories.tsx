import {
    closeWithEscape,
    INTERACTION_BUDGET_MS,
    OVERLAY_BUDGET_MS,
    p95ToFrameReady,
    press,
    typeInto,
} from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageList, type PageListProps } from "./PageList"
import { LONG_PAGE_TITLE, manyPages, samplePage, samplePages, sampleTrashedPages } from "./pages-sample"
import type { PagesSearch } from "./pages-search"

function Stateful({ search: initial, ...args }: PageListProps) {
    const [search, setSearch] = useState<PagesSearch>(initial)
    return <PageList {...args} search={search} onSearchChange={setSearch} />
}

const meta = preview.meta({
    title: "Blocks/Pages/PageList",
    component: PageList,
    render: (args) => <Stateful {...args} />,
    args: {
        pages: samplePages,
        isLoading: false,
        onRetry: fn(),
        search: {},
        onSearchChange: fn(),
        workspace: "acme",
        onRestore: fn(),
        onDeleteForever: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-full flex-col overflow-auto py-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Pages" })
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(samplePages.length)
        await expect(canvas.getByRole("link", { name: "Release checklist" })).toBeVisible()
        await expect(canvas.getByText("Untitled")).toBeVisible()
    },
})

export const Loading = meta.story({
    args: { pages: [], isLoading: true },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("status", { name: "Loading pages" })).toBeVisible()
    },
})

export const ErrorState = meta.story({
    args: { pages: [], error: new Error("The server did not answer.") },
    play: async ({ canvas, userEvent, args }) => {
        await expect(await canvas.findByText("The server did not answer.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Retry" }))
        await expect(args.onRetry).toHaveBeenCalledTimes(1)
    },
})

export const Empty = meta.story({
    args: { pages: [] },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("No pages yet")).toBeVisible()
        await expect(canvas.getByText("Create one with New page.")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search pages" }), "zzz")
        await waitFor(() => expect(canvas.getByText("No pages match")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(await canvas.findByRole("link", { name: "Release checklist" })).toBeVisible()
    },
})

export const SearchByTitle = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search pages" }), "run")
        await waitFor(() => expect(canvas.queryByRole("link", { name: "Release checklist" })).toBeNull())
        await expect(canvas.getByRole("link", { name: "Runbook" })).toBeVisible()
    },
})

export const TrashedFilter = meta.story({
    args: { pages: sampleTrashedPages },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await userEvent.click(await screen.findByRole("switch", { name: "Trashed" }))
        await expect(await canvas.findByRole("group", { name: "Trashed pages" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Restore Old notes" })).toBeVisible()
    },
})

export const TrashRows = meta.story({
    args: { pages: sampleTrashedPages, search: { trashed: true } },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Restore Old notes" }))
        await expect(args.onRestore).toHaveBeenCalledWith(sampleTrashedPages[0]?.page_id)
    },
})

export const DeleteForever = meta.story({
    args: { pages: sampleTrashedPages, search: { trashed: true } },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Delete forever Old notes" }))
        await userEvent.click(await screen.findByRole("button", { name: "Delete forever" }))
        await waitFor(() => expect(args.onDeleteForever).toHaveBeenCalledWith(sampleTrashedPages[0]?.page_id))
    },
})

export const TrashEmpty = meta.story({
    args: { pages: [], search: { trashed: true } },
    play: async ({ canvas, userEvent }) => {
        await expect(await canvas.findByText("The trash is empty")).toBeVisible()
        await expect(canvas.getByText("Pages in the trash are deleted after 30 days.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
    },
})

export const LongTitle = meta.story({
    args: { pages: [samplePage(1, { title: LONG_PAGE_TITLE, icon: "🚀" }), ...samplePages] },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText(LONG_PAGE_TITLE)).toHaveAttribute("title", LONG_PAGE_TITLE)
    },
})

export const ThousandPages = meta.story({
    args: { pages: manyPages },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Page number 1")).toBeVisible()
        await expect(canvas.queryByText("Page number 1000")).toBeNull()
    },
})

export const PerfSearchThousandPages = meta.story({
    args: { pages: manyPages },
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Search pages" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfOpenFilters = meta.story({
    args: { pages: manyPages },
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Filters" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
