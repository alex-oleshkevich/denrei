import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { MockupCard } from "./MockupCard"
import { bannerMockup, changedMockup, dispatcherMockup, sampleMockups } from "./mockups-sample"

const MOCKUP_URL = "/api/workspaces/:slug/mockups/:mockup_ref"
const longMockup = sampleMockups.find(({ key }) => key === "MCK-8") ?? bannerMockup

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Mockup card",
    component: MockupCard,
    args: {
        workspace: "acme",
        mockup: bannerMockup,
        isFocused: false,
        getCommands: ({ mockup_id, key, name, device }) => ({
            mockup_id,
            key,
            name,
            device,
            isApproved: false,
            rename: fn(),
            saveVersion: fn(),
            showVersions: fn(),
            duplicate: fn(),
            remove: fn(),
        }),
        className: "m-4 h-[268px] w-72",
    },
    render: (args) => (
        <ScreenAt path="/">
            <MockupCard {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign())
    },
})

export const Approved = meta.story({})

export const Focused = meta.story({ args: { isFocused: true } })

export const ChangedSinceApproval = meta.story({ args: { mockup: changedMockup } })

export const Desktop = meta.story({ args: { mockup: dispatcherMockup } })

export const LongName = meta.story({ args: { mockup: longMockup } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUP_URL, async () => delay("infinite")))
    },
})

export const NoPreview = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUP_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
