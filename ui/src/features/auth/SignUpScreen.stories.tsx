import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { SignUpScreen } from "./SignUpScreen"

const meta = preview.meta({
    component: SignUpScreen,
    title: "Blocks/Auth/Sign up form",
    args: { onSubmit: fn(async () => undefined) },
})

export const Default = meta.story({})

export const EmailTaken = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "The email has already been taken." })
        }),
    },
})

export const PerfSubmitWithErrors = meta.story({
    tags: ["perf", "!dev"],
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { email: "Sample server message." })
        }),
    },
})
