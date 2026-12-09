import { GroupBand, List } from "@denrei/kit/components/app/list"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { expect, fn } from "storybook/test"
import { sampleLabels } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueRow, RowTitleLink } from "./IssueRow"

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

export const Row = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getAllByText("PAY-12")[0]).toBeVisible()
        await expect(canvas.getByRole("img", { name: "In Progress" })).toBeVisible()
    },
})

export const BugRow = meta.story({ args: { type: "bug", priority: 1 } })

export const Unassigned = meta.story({ args: { assignee: undefined, priority: 0 } })

export const LongTitle = meta.story({
    args: {
        title: "Checkout totals drift by one cent whenever a discount code, a gift card and store credit are combined on a split shipment to a different country",
    },
})

export const Focused = meta.story({ args: { focused: true } })

export const Selected = meta.story({ args: { selected: true } })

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

export const DelegatedDark = meta.story({ ...Delegated.input, globals: { theme: "dark" } })

export const RowDark = meta.story({ ...Row.input, globals: { theme: "dark" } })

const labels = sampleLabels.slice(0, 2)

export const WithLabels = meta.story({
    args: { labels },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Bug")).toBeInTheDocument()
        await expect(canvas.getByText("Performance")).toBeInTheDocument()
    },
})

export const ManyLabelsShowTwo = meta.story({
    args: { labels: sampleLabels },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Bug")).toBeInTheDocument()
        await expect(canvas.getByText(/^Frontend, Backend/)).toHaveClass("sr-only")
    },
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
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await expect(canvas.getByRole("button", { name: "In Progress" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Backlog" })).toHaveAttribute("aria-expanded", "false")
    },
})

export const WithPickerTriggers = meta.story({
    args: {
        wrapProperty: (_property, trigger) => trigger,
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Priority: High/ })).toBeVisible()
        await expect(canvas.getByRole("button", { name: /Assignee: Ada Lovelace/ })).toBeVisible()
    },
})

export const TitleLink = meta.story({
    render: () => (
        <RowTitleLink link={<a href="#issue" />} className="line-clamp-2">
            Refunds fail when the card was replaced
        </RowTitleLink>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Refunds fail when the card was replaced" })).toBeVisible()
    },
})
