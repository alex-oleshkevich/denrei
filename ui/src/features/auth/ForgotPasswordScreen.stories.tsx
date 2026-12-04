import { expect, fn } from "storybook/test"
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
