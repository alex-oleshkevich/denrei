import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageList } from "./PageList"
import { LONG_PAGE_TITLE, manyPages, samplePage, samplePages, sampleTrashedPages } from "./pages-sample"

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
        await expect(canvas.getByText("Name")).toBeVisible()
        await expect(canvas.getByText("Updated")).toBeVisible()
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
    args: { query: "zzz" },
    play: async ({ canvas, userEvent, args }) => {
        await waitFor(() => expect(canvas.getByText("No pages match")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(args.onClearFilters).toHaveBeenCalledTimes(1)
    },
})

export const SearchByTitle = meta.story({
    args: { query: "run" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.queryByRole("link", { name: "Release checklist" })).toBeNull())
        await expect(canvas.getByRole("link", { name: "Runbook" })).toBeVisible()
    },
})

export const TrashRows = meta.story({
    args: { pages: sampleTrashedPages, isTrash: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Restore Old notes" }))
        await expect(args.onRestore).toHaveBeenCalledWith(sampleTrashedPages[0]?.page_id)
    },
})

export const DeleteForever = meta.story({
    args: { pages: sampleTrashedPages, isTrash: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Delete forever Old notes" }))
        await userEvent.click(await screen.findByRole("button", { name: "Delete forever" }))
        await waitFor(() => expect(args.onDeleteForever).toHaveBeenCalledWith(sampleTrashedPages[0]?.page_id))
    },
})

export const TrashEmpty = meta.story({
    args: { pages: [], isTrash: true },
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

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
