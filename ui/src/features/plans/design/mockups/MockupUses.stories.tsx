import { fn } from "storybook/test"
import preview from "../../../../../.storybook/preview"
import { createdPlan, samplePlan } from "../../plans-sample"
import { mockupCriterion } from "./approval"
import { MockupUses } from "./MockupUses"
import { changedMockup, queueMockup } from "./mockups-sample"

const naming = (issues: typeof samplePlan.issues, key: string) =>
    issues.map((issue) => ({ ...issue, criteria: [mockupCriterion(key)] }))

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Mockup uses",
    component: MockupUses,
    args: {
        workspace: "acme",
        mockup: { ...queueMockup, issues: [] },
        issues: naming(samplePlan.issues.slice(0, 2), "MCK-2"),
        onRetry: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-80">
                <Story />
            </div>
        ),
    ],
})

export const DraftIssues = meta.story({})

export const CreatedIssues = meta.story({
    args: {
        mockup: {
            ...changedMockup,
            issues: [{ key: "PAY-12", title: "Retry a payment", status: { name: "In Progress", category: "started" } }],
        },
        issues: createdPlan.issues,
    },
})

export const NoIssues = meta.story({ args: { issues: [] } })

export const Loading = meta.story({ args: { issues: undefined } })

export const LoadError = meta.story({ args: { issues: undefined, error: "Could not load the plan. Try again." } })

export const NoPlan = meta.story({ args: { mockup: { key: "MCK-7", plan: null, issues: [] } } })
