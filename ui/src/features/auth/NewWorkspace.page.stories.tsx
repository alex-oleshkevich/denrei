import { expect } from "storybook/test"
import { Route } from "@/routes/new"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

/** The /new route, outside the workspace shell. */
const meta = preview.meta({
    title: "Pages/Auth/NewWorkspace",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={sampleUser} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { level: 1 })).toBeVisible()
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })
