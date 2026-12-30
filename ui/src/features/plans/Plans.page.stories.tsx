import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/plans.index"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { PlansPage } from "./PlansPage"
import { samplePlans } from "./plans-sample"

const PLANS_URL = "/api/workspaces/:slug/plans"

const meta = preview.meta({
    title: "Pages/Plans/Plans",
    component: PlansPage,
    args: { workspace: "acme" },
    parameters: screen,
    render: (args) => (
        <ScreenAt path="/acme/plans">
            <PlansPage {...args} />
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

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlans([]))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PLANS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(PLANS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Mobile = meta.story({
    render: InTheApp.input.render,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
