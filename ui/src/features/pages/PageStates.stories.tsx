import { expect } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { PagesLoading, PagesNotFound } from "./PageStates"

const meta = preview.meta({
    title: "Blocks/Pages/PageStates",
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Loading = meta.story({
    render: () => <PagesLoading />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("status", { name: "Loading page" })).toBeVisible()
    },
})

export const NotFound = meta.story({
    render: () => <PagesNotFound workspace="acme" />,
    play: async ({ canvas }) => {
        await expect((await canvas.findAllByText("Page not found"))[0]).toBeVisible()
    },
})
