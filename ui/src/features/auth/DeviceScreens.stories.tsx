import { expect, fn, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { DeviceCodeScreen, DeviceDoneScreen } from "./DeviceScreens"

const meta = preview.meta({
    component: DeviceCodeScreen,
    title: "Blocks/Auth/DeviceCode",
    args: { onSubmit: fn(async () => undefined) },
})

export const Entry = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.type(canvas.getByLabelText("Code"), "BCDF-GHJK")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(args.onSubmit).toHaveBeenCalledWith("BCDF-GHJK"))
    },
})

export const WrongCode = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(422, "Invalid", { user_code: "That code is not valid. Check it and try again." })
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Code"), "AAAA-AAAA")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(canvas.getByText("That code is not valid. Check it and try again.")).toBeVisible())
    },
})

export const TooManyAttempts = meta.story({
    args: {
        onSubmit: fn(async () => {
            throw new ApiError(429, "Too many attempts. Try again later.")
        }),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByLabelText("Code"), "AAAA-AAAA")
        await userEvent.click(canvas.getByRole("button", { name: "Continue" }))
        await waitFor(() => expect(canvas.getByText("Too many attempts. Try again later.")).toBeVisible())
    },
})

export const Connected = meta.story({
    render: () => <DeviceDoneScreen allowed />,
})

export const Denied = meta.story({
    render: () => <DeviceDoneScreen allowed={false} />,
})
