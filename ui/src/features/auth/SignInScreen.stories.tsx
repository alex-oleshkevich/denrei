import { expect, fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@/test/perf"
import preview from "../../../.storybook/preview"
import { SignInScreen } from "./SignInScreen"

const meta = preview.meta({ component: SignInScreen, args: { signupOpen: true, onSubmit: fn(async () => undefined) } })

export const Default = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.type(canvas.getByLabelText("Password"), "correct horse")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(args.onSubmit).toHaveBeenCalledWith({ email: "alex@example.com", password: "correct horse" })
    },
})

export const BadPassword = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "These credentials do not match our records." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.type(canvas.getByLabelText("Password"), "wrong")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(await canvas.findByText(/These credentials do not match/)).toBeVisible()
    },
})

export const Throttled = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(429, "Too many attempts. Try again in a minute.")
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Email"), "alex@example.com")
        await userEvent.type(canvas.getByLabelText("Password"), "wrong")
        await userEvent.click(canvas.getByRole("button", { name: "Sign in" }))
        await expect(await canvas.findByRole("alert")).toHaveTextContent("Too many attempts")
    },
})

export const SignupClosed = meta.story({
    args: { signupOpen: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link", { name: "Sign up" })).toBeNull()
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
        const submit = await canvas.findByRole("button", { name: "Sign in" })
        const p95 = await p95ToFrameReady({ run: () => press(submit) })
        await expect(await canvas.findByText("Sample server message.")).toBeVisible()
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
