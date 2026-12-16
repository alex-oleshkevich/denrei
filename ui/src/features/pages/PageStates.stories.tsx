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
})

export const NotFound = meta.story({
    render: () => <PagesNotFound workspace="acme" />,
})
