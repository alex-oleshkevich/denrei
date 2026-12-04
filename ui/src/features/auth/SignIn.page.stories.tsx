import { expect } from "storybook/test"
import { Route } from "@/routes/sign-in"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

/** The /sign-in route, outside the workspace shell. */
const meta = preview.meta({
    title: "Pages/Auth/SignIn",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={null} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { level: 1 })).toBeVisible()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })
