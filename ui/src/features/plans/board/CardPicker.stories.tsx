import { fn } from "storybook/test"
import { mockPlans } from "@/test/plan-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import { samplePlans } from "../plans-sample"
import { CardPicker } from "./CardPicker"

const meta = preview.meta({
    title: "Blocks/Plans/BoardCardPicker",
    component: CardPicker,
    args: { workspace: "acme", open: true, onOpenChange: fn(), onPick: fn() },
    decorators: [
        (Story) => (
            <ScreenAt path="/acme/plans/plan-offline">
                <Story />
            </ScreenAt>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

/** Type to search the issues, epics and releases of the workspace. */
export const Open = meta.story({})
