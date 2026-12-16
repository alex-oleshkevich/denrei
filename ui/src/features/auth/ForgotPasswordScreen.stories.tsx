import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { ForgotPasswordScreen } from "./ForgotPasswordScreen"

const meta = preview.meta({
    component: ForgotPasswordScreen,
    title: "Blocks/Auth/Forgot password form",
    args: { onSubmit: fn(async () => undefined) },
})

export const Default = meta.story()

export const Sent = meta.story({})

export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "Sample server message." })
        }),
    },
})
