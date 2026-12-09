import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
import { EmojiPicker } from "./emoji-picker"

const onChange = fn()

const options = [
    "📄",
    "📘",
    "📝",
    "🗒️",
    "📐",
    "🚂",
    "🚨",
    "🔐",
    "🗝️",
    "🔄",
    "⚖️",
    "💳",
    "⚡",
    "🎨",
    "🧪",
    "🧭",
    "🛠️",
    "📦",
    "🚀",
    "🧯",
    "📊",
    "🔍",
    "🧩",
    "🌱",
]

const meta = preview.meta({
    title: "Components/Emoji picker",
    tags: ["autodocs"],
    component: EmojiPicker,
    args: { value: "📦", options, onChange, label: "Page icon", removeLabel: "Remove icon" },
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

export const Selected = meta.story()

export const Empty = meta.story({ args: { value: null } })

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Page icon" }))
        const list = await within(document.body).findByRole("listbox", { name: "Page icon" })
        await expect(within(list).getByRole("option", { name: "📦" })).toHaveAttribute("aria-selected", "true")
    },
})

export const PicksAndCloses = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent }) => {
        onChange.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: "Page icon" }))
        await userEvent.click(await within(document.body).findByRole("option", { name: "🚀" }))
        await expect(onChange).toHaveBeenCalledWith("🚀")
        await waitFor(() => expect(within(document.body).queryByRole("listbox")).toBeNull())
    },
})

export const RemovesIcon = meta.story({
    play: async ({ canvas, userEvent }) => {
        onChange.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: "Page icon" }))
        await userEvent.click(await within(document.body).findByRole("button", { name: "Remove icon" }))
        await expect(onChange).toHaveBeenCalledWith(null)
    },
})

export const KeyboardOnly = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent }) => {
        onChange.mockClear()
        canvas.getByRole("button", { name: "Page icon" }).focus()
        await userEvent.keyboard("{Enter}")
        await within(document.body).findByRole("listbox")
        await userEvent.tab()
        await userEvent.keyboard("{Enter}")
        await expect(onChange).toHaveBeenCalledTimes(1)
        await userEvent.keyboard("{Escape}")
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Page icon" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (!screen.queryByRole("listbox")) return
                press(trigger)
                await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
