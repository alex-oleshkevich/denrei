import { closeOverlay, openOverlay } from "@/commands"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { CreateMockupHost } from "./CreateMockupHost"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Create mockup host",
    component: CreateMockupHost,
    args: { workspace: "acme", projects: sampleProjects },
    render: (args) => (
        <ScreenAt path="/">
            <CreateMockupHost {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign())
        openOverlay("createMockup")
        return () => closeOverlay()
    },
})

export const Default = meta.story({})
