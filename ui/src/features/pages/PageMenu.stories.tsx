import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageMenu } from "./PageMenu"

const url = "https://denrei.test/acme/pages/release-checklist-0190"

const meta = preview.meta({
    title: "Blocks/Pages/PageMenu",
    component: PageMenu,
    args: { url, onRename: fn(), onMoveTo: fn(), onNewSubpage: fn(), onGoToPage: fn(), onTrash: fn() },
    decorators: [
        (Story) => (
            <div className="flex h-64 w-80 justify-end p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await waitFor(() => expect(screen.getByRole("menuitem", { name: "Rename" })).toBeVisible())
        await waitFor(() => expect(screen.getByRole("menuitem", { name: "Move to…" })).toBeVisible())
        await expect(screen.getByRole("menuitem", { name: "Copy link" })).toBeVisible()
        await expect(screen.getByRole("menuitem", { name: "Move to trash" })).toBeVisible()
    },
})

export const CopyLink = meta.story({
    play: async ({ canvas, userEvent }) => {
        const writeText = fn(() => Promise.resolve())
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }))
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(url))
    },
})

export const Rename = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        await expect(args.onRename).toHaveBeenCalledTimes(1)
    },
})

export const NewSubpage = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "New subpage" }))
        await expect(args.onNewSubpage).toHaveBeenCalledTimes(1)
    },
})

export const MoveTo = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }))
        await expect(args.onMoveTo).toHaveBeenCalledTimes(1)
    },
})

export const GoToPage = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Go to page…" }))
        await expect(args.onGoToPage).toHaveBeenCalledTimes(1)
    },
})

export const MoveToTrash = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move to trash" }))
        await expect(args.onTrash).toHaveBeenCalledTimes(1)
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Page actions" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=dropdown-menu-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
