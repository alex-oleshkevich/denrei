import { Toaster } from "@denrei/kit/components/ui/toast"
import { delay, HttpResponse, http } from "msw"
import { useState } from "react"
import { fn } from "storybook/test"
import { mockPlanFacts } from "@/test/plan-facts-handlers"
import { sampleUser } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import type { PlanPaneProps } from "../plan-pane"
import { emptyPlan, samplePlan } from "../plans-sample"
import ScratchpadPane from "./ScratchpadPane"
import { scratchpadDraftKey } from "./scratchpad-data"
import { almostFullScratchpad, longWordScratchpad } from "./scratchpad-sample"

const SCRATCHPAD_URL = "/api/workspaces/:slug/plans/:plan_id/scratchpad"

function WithToolbar(props: PlanPaneProps) {
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    return (
        <>
            <div className="flex h-toolbar shrink-0 items-center border-line-secondary border-b px-3">
                <div ref={setToolbar} className="ml-auto flex items-center gap-1" />
            </div>
            <div className="@container/main flex min-h-0 flex-1 flex-col overflow-auto">
                <ScratchpadPane {...props} toolbar={toolbar} />
            </div>
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Plans/Scratchpad",
    component: ScratchpadPane,
    args: {
        workspace: "acme",
        plan: samplePlan,
        toolbar: null,
        onAdd: fn(),
        onChange: fn(),
        onRemove: fn(),
        onSelect: fn(),
    },
    parameters: { bare: true },
    render: (args) => (
        <Toaster>
            <ScreenAt path="/acme/plans/plan-offline">
                <WithToolbar {...args} />
            </ScreenAt>
        </Toaster>
    ),
    beforeEach({ msw }) {
        msw.use(
            ...mockPlanFacts(),
            http.get("/api/me", () => HttpResponse.json(sampleUser)),
        )
    },
})

export const WithNotes = meta.story({})

export const Empty = meta.story({ args: { plan: emptyPlan } })

export const AlmostFull = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ scratchpads: { [samplePlan.plan_id]: almostFullScratchpad } }))
    },
})

export const LongText = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ scratchpads: { [samplePlan.plan_id]: longWordScratchpad } }))
    },
})

export const SavesFail = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ failsToSave: true }))
    },
})

export const UnsavedFromEarlier = meta.story({
    beforeEach() {
        const key = scratchpadDraftKey(sampleUser.user_id, "acme", samplePlan.plan_id)
        localStorage.setItem(key, JSON.stringify({ text: "Ask the depot how long a shift is.", base: "" }))
        return () => localStorage.removeItem(key)
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SCRATCHPAD_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(SCRATCHPAD_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const Narrow = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
