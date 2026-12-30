import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanIssueDetails } from "./PlanIssueDetails"
import type { PlanIssue, PlanView } from "./plans-data"
import { createdPlan, samplePlan } from "./plans-sample"

const issueOf = ({ issues }: PlanView, id: string) =>
    issues.find(({ plan_item_id }) => plan_item_id === id) as PlanIssue

const meta = preview.meta({
    title: "Blocks/Plans/Plan issue details",
    component: PlanIssueDetails,
    args: { issue: issueOf(samplePlan, "issue-send"), plan: samplePlan, onChange: fn() },
})

export const Filled = meta.story({})

export const Created = meta.story({ args: { issue: issueOf(createdPlan, "issue-send"), plan: createdPlan } })

export const Empty = meta.story({ args: { issue: issueOf(samplePlan, "issue-banner") } })
