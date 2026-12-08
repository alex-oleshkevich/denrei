import { expect, fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { LabelFilter } from "./LabelFilter"

const meta = preview.meta({
    title: "Blocks/Runners/Label filter",
    component: LabelFilter,
    parameters: { layout: "padded" },
    args: {
        labels: ["arch=arm64", "os=linux", "os=macos", "team=infra"],
        selected: [],
        onToggle: fn(),
        onClear: fn(),
    },
})

export const FilterNone = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "os=macos" }))
        await expect(args.onToggle).toHaveBeenCalledWith("os=macos")
        await expect(canvas.queryByRole("button", { name: "Clear" })).toBeNull()
    },
})

export const FilterSelected = meta.story({
    args: { selected: ["os=macos", "team=infra"] },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "os=macos" })).toHaveAttribute("aria-pressed", "true")
        await expect(canvas.getByRole("button", { name: "Clear" })).toBeVisible()
    },
})
