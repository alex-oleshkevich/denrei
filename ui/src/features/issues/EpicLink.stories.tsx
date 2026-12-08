import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicLink } from "./EpicLink"

const meta = preview.meta({
    title: "Blocks/Issues/Epic link",
    component: EpicLink,
    args: { workspace: "acme", projectKey: "MOB", epic_id: "e1" },
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Open epic" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/e1",
        )
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
