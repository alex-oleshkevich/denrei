import { Toaster } from "@denrei/kit/components/ui/toast"
import { mockPlanFacts } from "@/test/plan-facts-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../.storybook/preview"
import { samplePlan } from "../plans-sample"
import { PlanReferencesButton } from "./PlanReferencesButton"

const meta = preview.meta({
    title: "Blocks/Plans/References button",
    component: PlanReferencesButton,
    args: { workspace: "acme", planId: samplePlan.plan_id },
    parameters: { bare: true },
    render: (args) => (
        <Toaster>
            <ScreenAt path="/acme/plans/plan-offline">
                <div className="flex p-3">
                    <PlanReferencesButton {...args} />
                </div>
            </ScreenAt>
        </Toaster>
    ),
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts())
    },
})

export const Default = meta.story({})

export const SavesFail = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanFacts({ failsToSave: true }))
    },
})
