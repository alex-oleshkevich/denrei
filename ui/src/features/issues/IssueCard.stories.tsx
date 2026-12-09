import { expect } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Login button does nothing on Safari")).toBeVisible()
    },
})

export const LongTitle = meta.story({
    args: { title: "Checkout fails when the cart holds more than twenty items and the shipping address wraps" },
})

export const Bare = meta.story({ args: { assignee: undefined, labels: [], priority: 0 } })

export const HiddenProperties = meta.story({
    args: { hide: ["labels", "updated"] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByText("Updated 2h")).toBeNull()
    },
})

export const Delegated = meta.story({
    args: { delegate: { name: "Build Agent", hue: "indigo", agent: true } },
})

export const DelegatedNoAssignee = meta.story({
    args: { assignee: undefined, delegate: { name: "Build Agent", hue: "indigo", agent: true } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
