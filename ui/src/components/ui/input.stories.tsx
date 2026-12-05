import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Input } from "./input"

const meta = preview.meta({
    component: Input,
    title: "Components/Primitives/Input",
    args: { "aria-label": "Issue title", placeholder: "Issue title", onChange: fn() },
})

export const Default = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const input = canvas.getByRole("textbox", { name: "Issue title" })
        await userEvent.type(input, "Crash on save")
        await expect(input).toHaveValue("Crash on save")
        await expect(args.onChange).toHaveBeenCalled()
    },
})

export const Filled = meta.story({ args: { defaultValue: "Crash when saving a draft offline" } })

export const Invalid = meta.story({ args: { "aria-invalid": true, defaultValue: "x" } })

export const Disabled = meta.story({
    args: { disabled: true, defaultValue: "Read only" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Issue title" })).toBeDisabled()
    },
})
