import { SampleChange } from "@denrei/kit/components/app/agent-change-sample"
import { GroupBand, List, RowTitleLink } from "@denrei/kit/components/app/list"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import type { ReactElement } from "react"
import { fn } from "storybook/test"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRow } from "./IssueRow"

const ada = { name: "Ada Lovelace", hue: "indigo" } as const

const meta = preview.meta({
    title: "Blocks/Issues/Issue row",
    tags: ["autodocs"],
    component: IssueRow,
    args: {
        issueKey: "PAY-12",
        title: "Refunds fail when the card was replaced",
        type: "task",
        status: { name: "In Progress", category: "started" },
        priority: 2,
        assignee: ada,
        updated: "2h",
    },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

export const Row = meta.story({})

export const BugRow = meta.story({ args: { type: "bug", priority: 1 } })

export const Unassigned = meta.story({ args: { assignee: undefined, priority: 0 } })

export const LongTitle = meta.story({
    args: {
        title: "Checkout totals drift by one cent whenever a discount code, a gift card and store credit are combined on a split shipment to a different country",
    },
})

export const Focused = meta.story({ args: { focused: true } })

export const Selected = meta.story({ args: { selected: true } })

export const Mobile = meta.story({
    args: {
        ...LongTitle.input.args,
        actions: (
            <RowMenu
                label="Actions for PAY-12"
                getActions={() => [
                    { id: "status", label: "Change status…", onSelect: fn() },
                    { id: "priority", label: "Change priority…", onSelect: fn() },
                    { id: "copy-id", label: "Copy ID", onSelect: fn() },
                ]}
            />
        ),
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
    args: {
        type: "bug",
        title: "Checkout totals drift by one cent whenever a discount code is combined with a gift card",
    },
})

const buildAgent = { name: "Build Agent", hue: "indigo", agent: true } as const

export const Delegated = meta.story({ args: { delegate: buildAgent } })

export const DelegatedNoAssignee = meta.story({ args: { assignee: undefined, delegate: buildAgent } })

export const DelegatedNarrow = meta.story({
    ...Narrow.input,
    args: { ...Narrow.input.args, delegate: buildAgent },
})

const picking = { canDelegate: true, wrapProperty: (_property: unknown, trigger: ReactElement) => trigger }

export const DelegateButton = meta.story({ args: { ...picking, delegate: buildAgent } })

export const DelegateButtonEmpty = meta.story({ args: { ...picking, focused: true } })

export const DelegatedDark = meta.story({ ...Delegated.input, globals: { theme: "dark" } })

export const RowDark = meta.story({ ...Row.input, globals: { theme: "dark" } })

const labels = sampleLabels.slice(0, 2)

export const WithLabels = meta.story({
    args: { labels },
})

export const ManyLabelsShowTwo = meta.story({
    args: { labels: sampleLabels },
})

export const WithLabelsDark = meta.story({ ...WithLabels.input, globals: { theme: "dark" } })

export const Grouped = meta.story({
    render: (args) => (
        <List aria-label="Issues">
            <GroupBand
                label="In Progress"
                onToggle={fn()}
                actions={
                    <Button variant="ghost" size="icon-sm" aria-label="New issue in In Progress">
                        <Plus />
                    </Button>
                }
            />
            <IssueRow {...args} />
            <IssueRow {...args} issueKey="PAY-11" type="bug" title="Webhook retries stop after one day" />
            <GroupBand label="Backlog" collapsed onToggle={fn()} />
        </List>
    ),
})

export const WithPickerTriggers = meta.story({
    args: {
        wrapProperty: (_property, trigger) => trigger,
    },
})

export const TitleLink = meta.story({
    render: () => (
        <RowTitleLink link={<a href="#issue" />} className="line-clamp-2">
            Refunds fail when the card was replaced
        </RowTitleLink>
    ),
})

export const WithReleaseAndApps = meta.story({
    args: { labels, release: "3.2 · December", apps: "Web, iOS" },
})

export const WithReleaseAndAppsDark = meta.story({ ...WithReleaseAndApps.input, globals: { theme: "dark" } })

export const LongReleaseAndApps = meta.story({
    args: {
        release: "3.2 · The December release with a very long name",
        apps: "Web, iOS, Android, Desktop, Public API",
    },
})

const pullRequest = {
    state: "open",
    checks: "failing",
    number: 90,
    title: "Remove low-value tests",
    href: "https://github.com/acme/pay/pull/90",
    isLastKnown: false,
} as const

export const WithPullRequest = meta.story({ args: { ...picking, labels, pullRequest, delegate: buildAgent } })

export const WithMergedPullRequestNarrow = meta.story({
    ...Narrow.input,
    args: { ...Narrow.input.args, pullRequest: { ...pullRequest, state: "merged" } },
})

export const PullRequestColumnEmpty = meta.story({ args: { pullRequest: null } })

const spend = {
    tokens: { input: 412_000, output: 38_000, cached_input: 1_200_000 },
    cost_usd: 1240.18,
    is_cost_partial: true,
}

export const WithSpend = meta.story({ args: { ...picking, labels, pullRequest, spend, delegate: buildAgent } })

export const WithSpendTokensOnly = meta.story({ args: { spend: { ...spend, cost_usd: null, is_cost_partial: false } } })

export const WithSpendNarrow = meta.story({
    ...Narrow.input,
    args: { ...Narrow.input.args, pullRequest, spend },
})

export const ByAnAgent = meta.story({
    render: (args) => <SampleChange>{(change) => <IssueRow {...args} change={change} />}</SampleChange>,
})
