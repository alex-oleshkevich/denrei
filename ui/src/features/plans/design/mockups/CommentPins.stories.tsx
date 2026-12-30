import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { MockupStage } from "./MockupStage"
import { actionComponent, htmlMockup, queueMockup } from "./mockups-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Comment pins",
    component: MockupStage,
    args: {
        mockup: { ...queueMockup, components: [actionComponent], variants: [], issues: [] },
        actions: { addComment: fn(), changeComment: fn(), removeComment: fn() },
        zoom: "75",
        isPlacing: false,
        onPlacingEnd: fn(),
    },
})

/** Click a pin to open it. The one at the right edge lost its part. */
export const Default = meta.story({})

export const ChoosingAPlace = meta.story({ args: { isPlacing: true } })

export const PointedAt = meta.story({ args: { activeId: "comment-empty" } })

/** The pins keep their size. */
export const SmallScreen = meta.story({ args: { zoom: "50" } })

export const OnHtml = meta.story({ args: { mockup: { ...htmlMockup, components: [], variants: [], issues: [] } } })
