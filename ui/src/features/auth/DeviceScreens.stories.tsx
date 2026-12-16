import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { DeviceCodeScreen, DeviceDoneScreen } from "./DeviceScreens"

const meta = preview.meta({
    component: DeviceCodeScreen,
    title: "Blocks/Auth/DeviceCode",
    args: { onSubmit: fn(async () => undefined) },
})

export const Entry = meta.story({})

export const WrongCode = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { user_code: "That code is not valid. Check it and try again." })
        }),
    },
})

export const TooManyAttempts = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(429, "Too many attempts. Try again later.")
        }),
    },
})

export const Connected = meta.story({
    render: () => <DeviceDoneScreen allowed />,
})

export const Denied = meta.story({
    render: () => <DeviceDoneScreen allowed={false} />,
})
