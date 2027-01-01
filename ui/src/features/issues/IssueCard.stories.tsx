import { SampleChange } from "@denrei/kit/components/app/agent-change-sample"
import { sampleLabels, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueCard } from "./IssueCard"

const [member] = sampleMembers

const meta = preview.meta({
    title: "Blocks/Issues/Issue card",
    tags: ["autodocs"],
    component: IssueCard,
    args: {
        issueKey: "MOB-12",
        title: "Login button does nothing on Safari",
        status: sampleStatuses[2],
        priority: 2,
        assignee: { name: member?.name ?? "", hue: "indigo" },
        labels: sampleLabels.slice(0, 2),
        updated: "2h",
    },
    decorators: [
        (Story) => (
            <div className="w-76">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const LongTitle = meta.story({
    args: { title: "Checkout fails when the cart holds more than twenty items and the shipping address wraps" },
})

export const Bare = meta.story({ args: { assignee: undefined, labels: [], priority: 0 } })

export const HiddenProperties = meta.story({
    args: { hide: ["labels", "updated"] },
})

export const Delegated = meta.story({
    args: { delegate: { name: "Build Agent", hue: "indigo", agent: true } },
})

export const DelegatedNoAssignee = meta.story({
    args: { assignee: undefined, delegate: { name: "Build Agent", hue: "indigo", agent: true } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithReleaseAndApps = meta.story({
    args: { release: "3.2 · December", apps: "Web, iOS" },
})

export const LongReleaseAndAppsDark = meta.story({
    args: {
        release: "3.2 · The December release with a very long name",
        apps: "Web, iOS, Android, Desktop, Public API",
    },
    globals: { theme: "dark" },
})

export const WithPullRequest = meta.story({
    args: {
        pullRequest: {
            state: "open",
            checks: "failing",
            number: 90,
            title: "Remove low-value tests",
            href: "https://github.com/acme/mobile/pull/90",
            isLastKnown: false,
        },
    },
})

export const WithSpend = meta.story({
    args: {
        ...WithPullRequest.input.args,
        spend: {
            tokens: { input: 412_000, output: 38_000, cached_input: 1_200_000 },
            cost_usd: 3.12,
            is_cost_partial: true,
        },
    },
})

export const ByAnAgent = meta.story({
    render: (args) => <SampleChange>{(change) => <IssueCard {...args} change={change} />}</SampleChange>,
})
