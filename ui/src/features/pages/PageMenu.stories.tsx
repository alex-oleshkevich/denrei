import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageMenu } from "./PageMenu"

const url = "https://denrei.test/acme/pages/release-checklist-0190"

const meta = preview.meta({
    title: "Blocks/Pages/PageMenu",
    component: PageMenu,
    args: {
        url,
        isFullWidth: false,
        isDuplicating: false,
        onRename: fn(),
        onMoveTo: fn(),
        onNewSubpage: fn(),
        onDuplicate: fn(),
        onGoToPage: fn(),
        onToggleFullWidth: fn(),
        onTrash: fn(),
    },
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

export const Duplicate = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }))
        await expect(args.onDuplicate).toHaveBeenCalledTimes(1)
    },
})

export const Duplicating = meta.story({
    args: { isDuplicating: true },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await expect(await screen.findByRole("menuitem", { name: "Duplicating…" })).toHaveAttribute(
            "aria-disabled",
            "true",
        )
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

export const FullWidthOff = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        const item = await screen.findByRole("menuitem", { name: "Full width" })
        await expect(item.querySelector("svg")).toBeNull()
        await userEvent.click(item)
        await expect(args.onToggleFullWidth).toHaveBeenCalledTimes(1)
    },
})

export const FullWidthOn = meta.story({
    args: { isFullWidth: true },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        const item = await screen.findByRole("menuitem", { name: "Full width" })
        await expect(item.querySelector("svg")).not.toBeNull()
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
