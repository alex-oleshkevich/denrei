import { delay, HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/mockups.$mockup_key"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { samplePlans } from "../../plans-sample"
import { MockupPage, type MockupPageProps } from "./MockupPage"

const MOCKUP_URL = "/api/workspaces/:slug/mockups/:mockup_ref"

const inTheApp = ({ mockupKey }: MockupPageProps) => (
    <AppAt to={Route.to} params={{ workspace: "acme", mockup_key: mockupKey }} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Mockups/Mockup",
    component: MockupPage,
    args: { workspace: "acme", mockupKey: "MCK-2" },
    parameters: screen,
    render: (args) => (
        <ScreenAt path={`/acme/mockups/${args.mockupKey}`}>
            <MockupPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

export const Default = meta.story({})

export const InTheApp = meta.story({ render: inTheApp })

export const Mobile = meta.story({ render: inTheApp, globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Approved = meta.story({ args: { mockupKey: "MCK-1" } })

export const ChangedSinceApproval = meta.story({ args: { mockupKey: "MCK-6" } })

export const Variant = meta.story({ args: { mockupKey: "MCK-3" } })

export const Desktop = meta.story({ args: { mockupKey: "MCK-4" } })

export const Html = meta.story({ args: { mockupKey: "MCK-5" } })

export const NoPlanAndLongName = meta.story({ args: { mockupKey: "MCK-8" } })

export const SaveFails = meta.story({
    render: inTheApp,
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign({ failsToSave: true }))
    },
})

export const PlanFails = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get("/api/workspaces/:slug/plans/:plan_id", () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
    },
})

export const NotFound = meta.story({ args: { mockupKey: "MCK-404" } })

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUP_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(MOCKUP_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})
