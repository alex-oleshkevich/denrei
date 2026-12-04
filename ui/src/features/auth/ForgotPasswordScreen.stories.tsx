import { expect, fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
import preview from "../../../.storybook/preview"
import { ForgotPasswordScreen } from "./ForgotPasswordScreen"

const meta = preview.meta({ component: ForgotPasswordScreen, args: { onSubmit: fn(async () => undefined) } })

export const Default = meta.story()

export const Sent = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.click(canvas.getByRole("button", { name: "Send reset link" }))
        await expect(await canvas.findByRole("status")).toHaveTextContent("reset link is on its way")
        await expect(args.onSubmit).toHaveBeenCalledWith("alex@example.com")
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
        const submit = await canvas.findByRole("button", { name: "Send reset link" })
        const p95 = await p95ToFrameReady({ run: () => press(submit) })
        await expect(await canvas.findByText("Sample server message.")).toBeVisible()
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
