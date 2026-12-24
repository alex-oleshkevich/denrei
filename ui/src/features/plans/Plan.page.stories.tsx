import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/plans.$plan_id"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import { mockSession } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { PlanPage } from "./PlanPage"
import { createdPlan, emptyPlan, largePlan, longPlan, samplePlan, samplePlanSession, samplePlans } from "./plans-sample"

const PLAN_URL = "/api/workspaces/:slug/plans/:plan_id"

const inTheApp = (plan_id: string) => () => (
    <AppAt to={Route.to} params={{ workspace: "acme", plan_id }} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Plans/Plan",
    component: PlanPage,
    args: { workspace: "acme", planId: samplePlan.plan_id },
    parameters: screen,
    render: (args) => (
        <ScreenAt path={`/acme/plans/${args.planId}`}>
            <PlanPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlans([...samplePlans, largePlan]))
    },
})

export const Draft = meta.story({})

export const InTheApp = meta.story({ render: inTheApp(samplePlan.plan_id) })

export const Created = meta.story({ args: { planId: createdPlan.plan_id } })

export const Empty = meta.story({ args: { planId: emptyPlan.plan_id } })

export const LongTitles = meta.story({ args: { planId: longPlan.plan_id } })

export const ManyIssues = meta.story({ args: { planId: largePlan.plan_id } })

export const AgentWorking = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSession({ ...samplePlanSession, status: "running" }))
    },
})

export const SavesFail = meta.story({
    render: inTheApp(samplePlan.plan_id),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans, { failsToSave: true }))
    },
})

export const CreateFails = meta.story({
    render: inTheApp(samplePlan.plan_id),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans, { createError: "The project was deleted. Choose another one." }))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PLAN_URL, async () => delay("infinite")))
    },
})

export const NotFound = meta.story({ args: { planId: "plan-gone" } })

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PLAN_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
