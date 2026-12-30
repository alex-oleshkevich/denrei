import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { mockPlans } from "@/test/plan-handlers"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { ExistingEpicPicker } from "./ExistingEpicPicker"
import { samplePlan, samplePlans } from "./plans-sample"

const EPICS_URL = "/api/workspaces/:slug/projects/:project_id/epics"

const meta = preview.meta({
    title: "Blocks/Plans/Existing epic picker",
    component: ExistingEpicPicker,
    args: {
        workspace: "acme",
        open: true,
        onOpenChange: fn(),
        projectId: samplePlan.project?.project_id,
        usedIds: new Set<string>(),
        onPick: fn(),
    },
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

export const OfOneProject = meta.story({})

export const OfAllProjects = meta.story({ args: { projectId: undefined } })

export const NoEpics = meta.story({ args: { projectId: sampleProjects[0]?.project_id } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(EPICS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
