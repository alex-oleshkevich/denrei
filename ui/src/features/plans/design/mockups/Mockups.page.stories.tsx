import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import { Route } from "@/routes/$workspace/mockups.index"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { mockPlans } from "@/test/plan-handlers"
import { sampleUser } from "@/test/sample-data"
import { AppAt, ScreenAt, screen } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { samplePlans } from "../../plans-sample"
import { MockupsPage, type MockupsPageProps } from "./MockupsPage"
import { manyMockups } from "./mockups-sample"

const MOCKUPS_URL = "/api/workspaces/:slug/mockups"

function StatefulPage({ search: initial, ...props }: MockupsPageProps) {
    const [search, setSearch] = useState(initial)
    return <MockupsPage {...props} search={search} onSearchChange={setSearch} />
}

const inTheApp = () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />

const meta = preview.meta({
    title: "Pages/Mockups/Mockups",
    component: MockupsPage,
    args: { workspace: "acme", search: {}, onSearchChange: fn() },
    parameters: screen,
    render: (args) => (
        <ScreenAt path="/acme/mockups">
            <StatefulPage {...args} />
        </ScreenAt>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

export const Default = meta.story({})

export const InTheApp = meta.story({ render: inTheApp })

export const Mobile = meta.story({ render: inTheApp, globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Many = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign({ mockups: manyMockups }))
    },
})

export const Filtered = meta.story({ args: { search: { device: "phone", approval: "approved" } } })

export const NoMatch = meta.story({ args: { search: { device: "tablet", approval: "approved" } } })

export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanDesign({ mockups: [] }))
    },
})

export const PreviewsFail = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(`${MOCKUPS_URL}/:mockup_ref`, () =>
                HttpResponse.json({ message: "Server error" }, { status: 500 }),
            ),
        )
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
