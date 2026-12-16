import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ResetPasswordScreen } from "./ResetPasswordScreen"

const meta = preview.meta({
    component: ResetPasswordScreen,
    title: "Blocks/Auth/Reset password form",
    args: { email: "alex@example.com", onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({})

export const BadToken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "This password reset token is invalid." })
        }),
    },
})

export const ResubmitAfterMismatch = meta.story({})

export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "Sample server message." })
        }),
    },
})
