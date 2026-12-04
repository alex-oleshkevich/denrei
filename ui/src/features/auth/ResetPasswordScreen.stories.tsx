import { expect, fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ResetPasswordScreen } from "./ResetPasswordScreen"

const meta = preview.meta({
    component: ResetPasswordScreen,
    args: { email: "alex@example.com", onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.type(canvas.getByLabelText("New password"), "new password 1")
        await userEvent.type(canvas.getByLabelText("Confirm new password"), "new password 1")
        await userEvent.click(canvas.getByRole("button", { name: "Reset password" }))
        await expect(args.onSubmit).toHaveBeenCalledWith({
            email: "alex@example.com",
            password: "new password 1",
            password_confirmation: "new password 1",
        })
    },
})

export const BadToken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "This password reset token is invalid." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("New password"), "new password 1")
        await userEvent.type(canvas.getByLabelText("Confirm new password"), "new password 1")
        await userEvent.click(canvas.getByRole("button", { name: "Reset password" }))
        await expect(await canvas.findByText(/token is invalid/)).toBeVisible()
    },
})
