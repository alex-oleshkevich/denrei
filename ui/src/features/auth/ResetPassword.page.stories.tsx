import { expect } from "storybook/test"
import { Route } from "@/routes/reset-password.$token"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

/** The /reset-password/$token route, outside the workspace shell. */
const meta = preview.meta({
    title: "Pages/Auth/ResetPassword",
    parameters: screen,
    render: () => (
        <AppAt to={Route.to} params={{ token: "sample-token" }} search={{ email: sampleUser.email }} user={null} />
    ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { level: 1 })).toBeVisible()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })
