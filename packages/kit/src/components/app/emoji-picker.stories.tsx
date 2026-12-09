import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { closeWithEscape, INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
import { EmojiPicker } from "./emoji-picker"

const onChange = fn()

const meta = preview.meta({
    title: "Components/Emoji picker",
    tags: ["autodocs"],
    component: EmojiPicker,
    args: {
        value: "📦",
        onChange,
        label: "Choose an icon",
        removeLabel: "Remove icon",
        searchLabel: "Search emoji",
        emptyLabel: "No emoji found",
    },
    render: function Render(args) {
        const [value, setValue] = useState(args.value)
        return (
            <EmojiPicker
                {...args}
                value={value}
                onChange={(emoji) => {
                    args.onChange(emoji)
                    setValue(emoji)
                }}
            />
        )
    },
})

const openPicker = async ({
    canvas,
    userEvent,
}: {
    canvas: ReturnType<typeof within>
    userEvent: { click: (element: Element) => Promise<void> }
}) => {
    await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
    return within(document.body).findByRole("grid")
}

const type = (input: HTMLElement, text: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
}

export const Closed = meta.story({ args: { value: null } })

export const WithValue = meta.story()

export const Loading = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
        await waitFor(() => expect(document.querySelector("[frimousse-loading]")).not.toBeNull())
    },
})

export const Loaded = meta.story({
    args: { value: null },
    play: async (context) => {
        await openPicker(context)
        await expect(await within(document.body).findByRole("gridcell", { name: "Grinning face" })).toBeVisible()
        await expect(within(document.body).getByRole("searchbox", { name: "Search emoji" })).toHaveFocus()
    },
})

export const Searching = meta.story({
    args: { value: null },
    play: async (context) => {
        await openPicker(context)
        await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        await context.userEvent.keyboard("rocket")
        await waitFor(() => expect(within(document.body).getAllByRole("gridcell").length).toBeLessThan(5))
        await expect(within(document.body).getByRole("gridcell", { name: "Rocket" })).toBeVisible()
    },
})

export const NoMatch = meta.story({
    args: { value: null },
    play: async (context) => {
        await openPicker(context)
        await context.userEvent.keyboard("zzzzqqqq")
        await expect(await within(document.body).findByText("No emoji found")).toBeVisible()
    },
})

export const RemovesIcon = meta.story({
    play: async ({ canvas, userEvent }) => {
        onChange.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Remove icon" }))
        await expect(onChange).toHaveBeenCalledWith(null)
        await waitFor(() => expect(within(document.body).queryByRole("grid")).toBeNull())
    },
})

export const KeyboardPick = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent }) => {
        onChange.mockClear()
        canvas.getByRole("button", { name: "Choose an icon" }).focus()
        await userEvent.keyboard("{Enter}")
        await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        await userEvent.keyboard("rocket")
        await waitFor(() => expect(within(document.body).getAllByRole("gridcell").length).toBeLessThan(5))
        await userEvent.keyboard("{ArrowDown}")
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard("{ArrowLeft}")
        await userEvent.keyboard("{Enter}")
        await expect(onChange).toHaveBeenCalledTimes(1)
        await waitFor(() => expect(within(document.body).queryByRole("grid")).toBeNull())
    },
})

export const EscapeCloses = meta.story({
    play: async (context) => {
        onChange.mockClear()
        await openPicker(context)
        await context.userEvent.keyboard("{Escape}")
        await waitFor(() => expect(within(document.body).queryByRole("grid")).toBeNull())
        await expect(onChange).not.toHaveBeenCalled()
    },
})

export const NoNetworkRequest = meta.story({
    args: { value: null },
    play: async (context) => {
        const realFetch = window.fetch
        const requested: string[] = []
        window.fetch = (input, init) => {
            requested.push(String(input instanceof Request ? input.url : input))
            return realFetch(input, init)
        }
        const baseline = performance.getEntriesByType("resource").length
        try {
            await openPicker(context)
            await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        } finally {
            window.fetch = realFetch
        }
        const external = performance
            .getEntriesByType("resource")
            .slice(baseline)
            .map(({ name }) => new URL(name))
            .filter(({ origin }) => origin !== location.origin)
        await expect(requested).toEqual([])
        await expect(external).toEqual([])
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Choose an icon" })
        press(trigger)
        await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const PerfSearchKeystroke = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        press(await canvas.findByRole("button", { name: "Choose an icon" }))
        await within(document.body).findByRole("gridcell", { name: "Grinning face" })
        const input = screen.getByRole("searchbox", { name: "Search emoji" })
        let typed = false
        const p95 = await p95ToFrameReady({
            run: () => {
                typed = !typed
                type(input, typed ? "r" : "ro")
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
