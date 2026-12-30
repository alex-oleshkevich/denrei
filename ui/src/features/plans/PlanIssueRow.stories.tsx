import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlanIssueRow } from "./PlanIssueRow"
import type { PlanIssue, PlanView } from "./plans-data"
import { createdPlan, longPlan, samplePlan } from "./plans-sample"

const issueOf = ({ issues }: PlanView, id: string) =>
    issues.find(({ plan_item_id }) => plan_item_id === id) as PlanIssue

const meta = preview.meta({
    title: "Blocks/Plans/Plan issue row",
    component: PlanIssueRow,
    args: {
        workspace: "acme",
        issue: issueOf(samplePlan, "issue-map"),
        order: 2,
        after: "Download today's stops at the start of a shift",
        onToggle: fn(),
        onChange: fn(),
        getCommands: () => ({ isFirst: false, isLast: false, isLater: false, toggle: fn(), move: fn(), remove: fn() }),
    },
    decorators: [
        (Story) => (
            <div className="@container/main">
                <div className="doc-column">
                    <Story />
                </div>
            </div>
        ),
    ],
})

export const Closed = meta.story({})

export const Open = meta.story({ args: { openIn: samplePlan } })

export const Created = meta.story({ args: { issue: issueOf(createdPlan, "issue-map") } })

export const CreatedOpen = meta.story({
    args: {
        issue: issueOf(createdPlan, "issue-map"),
        canWait: true,
        openIn: createdPlan,
        getCommands: () => ({ toggle: fn() }),
    },
})

export const LongTitle = meta.story({ args: { issue: issueOf(longPlan, "issue-map") } })
