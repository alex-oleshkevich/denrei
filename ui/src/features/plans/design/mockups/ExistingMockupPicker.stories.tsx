import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { ExistingMockupPicker } from "./ExistingMockupPicker"

const MOCKUPS_URL = "/api/workspaces/:slug/mockups"

const meta = preview.meta({
    title: "Blocks/Plans/Existing mockup picker",
    component: ExistingMockupPicker,
    args: { workspace: "acme", onPick: fn(), onClose: fn() },
    decorators: [
        (Story) => (
            <ScreenAt path="/acme/plans/plan-offline">
                <Story />
            </ScreenAt>
        ),
    ],
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign())
    },
})

export const Open = meta.story({})

export const NoMockups = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign({ mockups: [] }))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUPS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUPS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
