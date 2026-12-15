import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageMenu } from "./PageMenu"

const meta = preview.meta({
    title: "Blocks/Pages/PageMenu",
    component: PageMenu,
    args: {
        workspace: "acme",
        commands: {
            title: "Release checklist",
            isTrashed: false,
            isFullWidth: false,
            rename: fn(),
            newSubpage: fn(),
            duplicate: fn(),
            openPicker: fn(),
            copyLink: fn(),
            toggleFullWidth: fn(),
            trash: fn(),
        },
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
        // GIVEN a live page
        // WHEN the page actions menu opens
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))

        // THEN it lists the page commands in order, with the destructive one after a separator
        await waitFor(() => expect(screen.getAllByRole("menuitem")).toHaveLength(7))
        const items = screen.getAllByRole("menuitem")
        await expect(items.map((item) => item.textContent)).toEqual([
            expect.stringMatching(/^Rename/),
            "New subpage",
            "Duplicate",
            "Move to…",
            "Copy link",
            "Full width",
            "Move to trash",
        ])
        await expect(screen.getByRole("separator")).toBeVisible()
        await expect(screen.getByRole("menuitem", { name: /^Rename/ })).toHaveTextContent("F2")
        await expect(screen.getByRole("menu").querySelector("svg")).toBeNull()
    },
})

export const CopyLink = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN Copy link is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }))

        // THEN the page copies its link
        await expect(args.commands.copyLink).toHaveBeenCalledTimes(1)
    },
})

export const Rename = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN Rename is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: /^Rename/ }))

        // THEN the page starts renaming
        await expect(args.commands.rename).toHaveBeenCalledTimes(1)
    },
})

export const NewSubpage = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN New subpage is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "New subpage" }))

        // THEN the page adds a subpage
        await expect(args.commands.newSubpage).toHaveBeenCalledTimes(1)
    },
})

export const Duplicate = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN Duplicate is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }))

        // THEN the page duplicates
        await expect(args.commands.duplicate).toHaveBeenCalledTimes(1)
    },
})

export const MoveTo = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN Move to is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move to…" }))

        // THEN the move-to picker is requested
        await expect(args.commands.openPicker).toHaveBeenCalledWith("moveTo")
    },
})

export const FullWidthOff = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a page that is not full width
        // WHEN Full width is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        const item = await screen.findByRole("menuitem", { name: "Full width" })
        await expect(item.querySelector("svg")).toBeNull()
        await userEvent.click(item)

        // THEN the page toggles its width
        await expect(args.commands.toggleFullWidth).toHaveBeenCalledTimes(1)
    },
})

export const FullWidthOn = meta.story({
    args: {
        commands: {
            title: "Release checklist",
            isTrashed: false,
            isFullWidth: true,
            newSubpage: fn(),
            duplicate: fn(),
            copyLink: fn(),
            toggleFullWidth: fn(),
            trash: fn(),
        },
    },
    play: async ({ canvas, userEvent }) => {
        // GIVEN a full width page
        // WHEN the menu opens
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))

        // THEN Full width shows a check
        const item = await screen.findByRole("menuitem", { name: "Full width" })
        await expect(item.querySelector("svg")).not.toBeNull()
    },
})

export const MoveToTrash = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        // GIVEN a live page
        // WHEN Move to trash is chosen
        await userEvent.click(canvas.getByRole("button", { name: "Page actions" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Move to trash" }))

        // THEN the page moves to the trash
        await expect(args.commands.trash).toHaveBeenCalledTimes(1)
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
