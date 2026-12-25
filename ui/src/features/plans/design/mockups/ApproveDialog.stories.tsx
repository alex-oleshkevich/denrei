import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { createdPlan, samplePlan } from "../../plans-sample"
import { ApproveDialog } from "./ApproveDialog"
import { mockupCriterion } from "./approval"
import { bannerMockup, changedMockup, sampleMockup } from "./mockups-sample"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Approve dialog",
    component: ApproveDialog,
    args: {
        mockup: bannerMockup,
        issues: samplePlan.issues,
        onApprove: fn(async () => bannerMockup),
        onChange: fn(),
        onClose: fn(),
    },
})

/** The issues whose titles match best are chosen. */
export const Default = meta.story({})

/** The issues that already name the mockup are chosen. */
export const Again = meta.story({
    args: {
        issues: samplePlan.issues.map((issue, index) =>
            index === 0 ? { ...issue, criteria: [...issue.criteria, mockupCriterion("MCK-1")] } : issue,
        ),
    },
})

export const NoDraftIssues = meta.story({
    args: { mockup: changedMockup, issues: createdPlan.issues.filter(({ issue }) => issue !== null) },
})

export const NoPlan = meta.story({
    args: { mockup: sampleMockup("mockup-alone", { key: "MCK-9", name: "Refund", plan: null }), issues: [] },
})
