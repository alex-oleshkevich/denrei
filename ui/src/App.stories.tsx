import { expect } from "storybook/test"
import preview from "../.storybook/preview"
import { App } from "./App"

const meta = preview.meta({ component: App })

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Denrei" })).toBeVisible()
    },
})
