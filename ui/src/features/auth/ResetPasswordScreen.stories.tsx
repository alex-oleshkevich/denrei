import { expect, fn, mocked, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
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
        await expect(canvas.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
            "href",
            "/forgot-password",
        )
    },
})

/** A mismatched confirmation lands on the password field; fixing only the confirmation still resubmits. */
export const ResubmitAfterMismatch = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        mocked(args.onSubmit).mockRejectedValueOnce(
            new ApiError(422, "Invalid", { password: "The password confirmation does not match." }),
        )
        await userEvent.type(canvas.getByLabelText("New password"), "new password 1")
        await userEvent.type(canvas.getByLabelText("Confirm new password"), "new password 2")
        await userEvent.click(canvas.getByRole("button", { name: "Reset password" }))
        await expect(await canvas.findByText(/confirmation does not match/)).toBeVisible()

        await userEvent.clear(canvas.getByLabelText("Confirm new password"))
        await userEvent.type(canvas.getByLabelText("Confirm new password"), "new password 1")
        await userEvent.click(canvas.getByRole("button", { name: "Reset password" }))
        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(2))
    },
})

/** Submitting answers with the server's field errors within one 120 Hz frame. */
export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "Sample server message." })
        }),
    },
    play: async ({ canvas }) => {
        const submit = await canvas.findByRole("button", { name: "Reset password" })
        const p95 = await p95ToFrameReady({ run: () => press(submit) })
        await expect(await canvas.findByText("Sample server message.")).toBeVisible()
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
