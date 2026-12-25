import { Toaster } from "@denrei/kit/components/ui/toast"
import { delay, HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { mockPlanFacts } from "@/test/plan-facts-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import { emptyPlan, samplePlan } from "../plans-sample"
import FactsPane from "./FactsPane"
import { longFacts } from "./facts-sample"

const FACTS_URL = "/api/workspaces/:slug/plans/:plan_id/facts"

const meta = preview.meta({
    title: "Blocks/Plans/Facts",
    component: FactsPane,
    args: {
        workspace: "acme",
        plan: samplePlan,
        toolbar: null,
        onAdd: fn(),
        onChange: fn(),
        onRemove: fn(),
        onSelect: fn(),
        onAsk: fn(),
        onShowMessage: fn(),
    },
    parameters: { bare: true },
    render: (args) => (
        <Toaster>
            <ScreenAt path="/acme/plans/plan-offline">
                <KeyboardHost />
                <div className="@container/main flex min-h-0 flex-1 flex-col overflow-auto">
                    <FactsPane {...args} />
                </div>
            </ScreenAt>
        </Toaster>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts())
    },
})

export const WithFacts = meta.story({})

export const Empty = meta.story({ args: { plan: emptyPlan } })

export const LongText = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ facts: { [samplePlan.plan_id]: longFacts } }))
    },
})

export const WithoutAChat = meta.story({ args: { onAsk: undefined, onShowMessage: undefined } })

export const SavesFail = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ failsToSave: true }))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(FACTS_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(FACTS_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Narrow = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
