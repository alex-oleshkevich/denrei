import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import type { PlanTab } from "@/commands"
import { Route } from "@/routes/$workspace/plans.$plan_id"
import { mockPlanBoard } from "@/test/plan-board-handlers"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import { mockSession } from "@/test/session-handlers"
import preview from "../../../.storybook/preview"
import { pagedBoard } from "./board/board-sample"
import { PlanPage, type PlanPageProps } from "./PlanPage"
import { createdPlan, emptyPlan, largePlan, longPlan, samplePlan, samplePlanSession, samplePlans } from "./plans-sample"

const PLAN_URL = "/api/workspaces/:slug/plans/:plan_id"

const inTheApp = (tab?: PlanTab, search?: Record<string, string>) => () => (
    <AppAt
        to={Route.to}
        params={{ workspace: "acme", plan_id: samplePlan.plan_id }}
        search={{ ...(tab && { tab }), ...search }}
        user={sampleUser}
    />
)

function StatefulPage({ tab: initial, isZen: startsZen, ...props }: PlanPageProps) {
    const [tab, setTab] = useState(initial)
    const [isZen, setZen] = useState(startsZen)
    return <PlanPage {...props} tab={tab} onTabChange={setTab} isZen={isZen} onZenChange={setZen} />
}

const meta = preview.meta({
    title: "Pages/Plans/Plan",
    component: PlanPage,
    args: {
        workspace: "acme",
        planId: samplePlan.plan_id,
        tab: "outline",
        onTabChange: fn(),
        isZen: false,
        onZenChange: fn(),
    },
    parameters: screen,
    render: (args) => (
        <ScreenAt path={`/acme/plans/${args.planId}`}>
            <StatefulPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlans([...samplePlans, largePlan]))
    },
})

export const Draft = meta.story({})

export const InTheApp = meta.story({ render: inTheApp("outline") })

export const Board = meta.story({ render: inTheApp() })

export const BoardWithPages = meta.story({
    render: inTheApp("board", { page: "page-questions" }),
    beforeEach({ msw }) {
        msw.use(...mockPlanBoard({ boards: { [samplePlan.plan_id]: pagedBoard } }))
    },
})

export const Facts = meta.story({ render: inTheApp("facts") })

export const Scratchpad = meta.story({ render: inTheApp("scratchpad") })

export const Zen = meta.story({ render: inTheApp("outline", { zen: "true" }) })

export const Created = meta.story({ args: { planId: createdPlan.plan_id } })

export const Empty = meta.story({ args: { planId: emptyPlan.plan_id } })

export const LongTitles = meta.story({ args: { planId: longPlan.plan_id } })

export const ManyIssues = meta.story({ args: { planId: largePlan.plan_id } })

export const AgentWorking = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockSession({ ...samplePlanSession, status: "running" }))
    },
})

export const ChatEnded = meta.story({
    render: inTheApp("outline"),
    beforeEach({ msw }) {
        msw.use(...mockSession({ ...samplePlanSession, status: "closed" }))
    },
})

export const SavesFail = meta.story({
    render: inTheApp("outline"),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans, { failsToSave: true }))
    },
})

export const CreateFails = meta.story({
    render: inTheApp("outline"),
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

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

export const Mobile = meta.story({ render: inTheApp("outline"), globals: MOBILE })

export const BoardMobile = meta.story({ render: inTheApp(), globals: MOBILE })

export const FactsMobile = meta.story({ render: inTheApp("facts"), globals: MOBILE })

export const ScratchpadMobile = meta.story({ render: inTheApp("scratchpad"), globals: MOBILE })

export const ZenMobile = meta.story({ render: inTheApp("outline", { zen: "true" }), globals: MOBILE })
