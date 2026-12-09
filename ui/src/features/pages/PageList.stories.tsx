import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, type userEvent as UserEvent, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageList } from "./PageList"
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
        onReorder: fn(),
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
    play: async ({ args, canvas, userEvent }) => {
        await expect(await canvas.findByText("No pages yet")).toBeVisible()
        await expect(canvas.getByText("Create the first page for this project.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "New page" }))
        await expect(args.onCreate).toHaveBeenCalledTimes(1)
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
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("The trash is empty")).toBeVisible()
        await expect(canvas.getByText("Pages in the trash are deleted after 30 days.")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Clear filters" })).toBeNull()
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

const rowTitles = (canvas: Pick<typeof screen, "getAllByRole">) =>
    canvas.getAllByRole("link").map((link: HTMLElement) => link.textContent)

const center = (element: Element) => {
    const { y, height } = element.getBoundingClientRect()
    return y + height / 2
}

const drag = async (
    userEvent: Pick<ReturnType<typeof UserEvent.setup>, "pointer">,
    handle: HTMLElement,
    target: HTMLElement,
    hold = false,
) => {
    const row = handle.closest("[data-list-row]") ?? handle
    const { x, y } = handle.getBoundingClientRect()
    const endY = y + 4 + center(target) - center(row)
    await userEvent.pointer([
        { keys: "[MouseLeft>]", target: handle, coords: { clientX: x + 4, clientY: y + 4 } },
        { coords: { clientX: x + 4, clientY: y + 20 } },
        { coords: { clientX: x + 4, clientY: endY } },
        ...(hold ? [] : [{ keys: "[/MouseLeft]" }]),
    ])
}

export const Tree = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Expand Mobile handbook" })).toHaveAttribute(
            "aria-expanded",
            "false",
        )
        await expect(rowTitles(canvas)).toEqual(["Mobile handbook", "Release checklist"])
    },
})

export const Expanded = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Expand Mobile handbook" }))
        await userEvent.click(await canvas.findByRole("button", { name: "Expand SSO rollout" }))
        await expect(rowTitles(canvas)).toEqual([
            "Mobile handbook",
            "On-call",
            "SSO rollout",
            "SSO runbook",
            "Release checklist",
        ])
        await userEvent.click(canvas.getByRole("button", { name: "Collapse Mobile handbook" }))
        await waitFor(() => expect(rowTitles(canvas)).toEqual(["Mobile handbook", "Release checklist"]))
    },
})

export const FlatWithPath = meta.story({
    args: { pages: sampleTreePages, nested: true, query: "sso" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("in Mobile handbook")).toBeVisible())
        await expect(canvas.getByText("in Mobile handbook › SSO rollout")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: /Expand/ })).toBeNull()
    },
})

export const AddSubpage = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Add subpage to Release checklist" }))
        await expect(args.onAddSubpage).toHaveBeenCalledWith(samplePage(24).page_id)
    },
})

export const MoveUp = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Actions for Release checklist" }))
        await expect(screen.queryByRole("menuitem", { name: "Move down" })).toBeNull()
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move up" }))
        await expect(args.onReorder).toHaveBeenCalledWith(samplePage(24).page_id, null)
    },
})

export const MoveDown = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Actions for Mobile handbook" }))
        await expect(screen.queryByRole("menuitem", { name: "Move up" })).toBeNull()
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move down" }))
        await expect(args.onReorder).toHaveBeenCalledWith(samplePage(21).page_id, samplePage(24).page_id)
    },
})

export const DragReorder = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent, args }) => {
        const handle = await canvas.findByRole("button", { name: "Drag to reorder Release checklist" })
        await drag(userEvent, handle, canvas.getByRole("link", { name: "Mobile handbook" }))
        await waitFor(() => expect(args.onReorder).toHaveBeenCalledWith(samplePage(24).page_id, null))
    },
})

export const DropOnOtherParent = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Expand Mobile handbook" }))
        const handle = await canvas.findByRole("button", { name: "Drag to reorder On-call" })
        await drag(userEvent, handle, await canvas.findByRole("link", { name: "Release checklist" }))
        await expect(args.onReorder).not.toHaveBeenCalled()
    },
})

export const PerfToggleExpand = meta.story({
    tags: ["perf", "!dev"],
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas }) => {
        const toggle = await canvas.findByRole("button", { name: "Expand Mobile handbook" })
        const p95 = await p95ToFrameReady({ run: () => press(toggle) })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const TreeDark = meta.story({
    args: { pages: sampleTreePages, nested: true },
    globals: { theme: "dark" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Expand Mobile handbook" }))
    },
})

export const TreeMobile = meta.story({
    args: { pages: sampleTreePages, nested: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Expand Mobile handbook" }))
    },
})

export const DragInProgress = meta.story({
    args: { pages: sampleTreePages, nested: true },
    play: async ({ canvas, userEvent }) => {
        const handle = await canvas.findByRole("button", { name: "Drag to reorder Release checklist" })
        await drag(userEvent, handle, canvas.getByRole("link", { name: "Mobile handbook" }), true)
        await expect(handle).toHaveAttribute("aria-pressed", "true")
    },
})
