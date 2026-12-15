import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ShowMore } from "./show-more"

const LONG_TEXT = Array.from({ length: 40 }, (_, line) => `Line ${line + 1} of a long prompt.`).join("\n")

const meta = preview.meta({
    title: "Components/Show more",
    tags: ["autodocs"],
    component: ShowMore,
    args: { className: "whitespace-pre-wrap break-words text-ui" },
})

export const Short = meta.story({
    args: { children: "A short prompt." },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Show more" })).toBeNull()
    },
})

export const Collapsed = meta.story({
    args: { children: LONG_TEXT },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Show more" })).toHaveAttribute("aria-expanded", "false")
    },
})

export const Expanded = meta.story({
    args: { children: LONG_TEXT },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Show more" }))
        await expect(canvas.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true")
    },
})

export const ThreeLines = meta.story({
    args: { children: LONG_TEXT, lines: 3 },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Show more" })).toHaveAttribute("aria-expanded", "false")
    },
})
