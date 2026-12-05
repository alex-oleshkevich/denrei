import { expect } from "storybook/test"
import { Route } from "@/routes/forgot-password"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Screens/Auth/Forgot password",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={null} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { level: 1 })).toBeVisible()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })
