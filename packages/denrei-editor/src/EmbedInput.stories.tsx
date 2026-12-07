import { expect, fn } from "storybook/test"
import preview from "../.storybook/preview"
import { EmbedInput } from "./EmbedInput"

const meta = preview.meta({
    title: "Components/Embed input",
    tags: ["autodocs"],
    component: EmbedInput,
    args: { onSubmit: fn(), onCancel: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByRole("textbox", { name: "Embed URL" })).toHaveFocus()
        await userEvent.type(canvas.getByRole("textbox"), "https://vimeo.com/76979871{Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith("https://vimeo.com/76979871")
    },
})

export const Unsupported = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox"), "https://example.com{Enter}")
        await expect(await canvas.findByText("Not a supported link")).toBeInTheDocument()
        await expect(args.onSubmit).not.toHaveBeenCalled()
    },
})

export const Cancel = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox"), "{Escape}")
        await expect(args.onCancel).toHaveBeenCalledOnce()
    },
})
