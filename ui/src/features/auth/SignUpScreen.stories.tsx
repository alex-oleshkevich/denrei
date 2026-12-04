import { expect, fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { SignUpScreen } from "./SignUpScreen"

const meta = preview.meta({ component: SignUpScreen, args: { onSubmit: fn(async () => undefined) } })

export const Default = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.type(canvas.getByLabelText("Name"), "Alex Rivera")
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.type(canvas.getByLabelText("Password"), "correct horse battery")
        await userEvent.click(canvas.getByRole("button", { name: "Create account" }))
        await expect(args.onSubmit).toHaveBeenCalledWith({
            name: "Alex Rivera",
            email: "alex@example.com",
            password: "correct horse battery",
        })
    },
})

export const EmailTaken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "The email has already been taken." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Name"), "Alex")
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.type(canvas.getByLabelText("Password"), "correct horse battery")
        await userEvent.click(canvas.getByRole("button", { name: "Create account" }))
        await expect(await canvas.findByText(/already been taken/)).toBeVisible()
    },
})
