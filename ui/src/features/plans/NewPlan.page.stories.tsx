import { Route } from "@/routes/$workspace/plans.new"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import { mockAgentChoices } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { NewPlanPage } from "./NewPlanPage"
import { samplePlans } from "./plans-sample"

const meta = preview.meta({
    title: "Pages/Plans/NewPlan",
    component: NewPlanPage,
    args: { workspace: "acme" },
    parameters: screen,
    render: (args) => (
        <ScreenAt path="/acme/plans/new">
            <NewPlanPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

export const Default = meta.story({})

export const InTheApp = meta.story({
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const NoAgents = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockAgentChoices([]))
    },
})

export const Mobile = meta.story({
    render: InTheApp.input.render,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
