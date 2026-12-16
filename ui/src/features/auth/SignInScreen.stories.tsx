import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { SignInScreen } from "./SignInScreen"

const meta = preview.meta({
    component: SignInScreen,
    title: "Blocks/Auth/Sign in form",
    args: { signupOpen: true, onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({})

export const BadPassword = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "These credentials do not match our records." })
        }),
    },
})

export const Throttled = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(429, "Too many attempts. Try again in a minute.")
        }),
    },
})

export const SignupClosed = meta.story({
    args: { signupOpen: false },
})

export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "Sample server message." })
        }),
    },
})
