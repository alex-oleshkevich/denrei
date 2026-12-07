import { Toaster } from "@denrei/kit/components/ui/toast"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CommentBox } from "./CommentBox"

const meta = preview.meta({
    title: "Blocks/Issues/Comment box",
    component: CommentBox,
    args: { onSubmit: fn(() => Promise.resolve()) },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mx-auto w-full max-w-3xl">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Empty = meta.story({
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const SendsWithTheButton = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))

        await expect(args.onSubmit).toHaveBeenCalledWith("Looks good")
        await waitFor(() => expect(editor).toHaveTextContent(""))
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const FailureKeepsText = meta.story({
    args: { onSubmit: fn(() => Promise.reject(new Error("The server broke"))) },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))

        await expect(await screen.findByText("The server broke")).toBeVisible()
        await expect(editor).toHaveTextContent("Looks good")
    },
})
