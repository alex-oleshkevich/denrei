import { Chip } from "@denrei/kit/components/app/pills"
import { fn } from "storybook/test"
import { sampleIssue, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { DelegatePicker, IssuePropertyPickers, ReporterPicker } from "./IssuePropertyPickers"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

const meta = preview.meta({
    title: "Blocks/Issues/Issue property pickers",
    component: IssuePropertyPickers,
    args: {
        values: sampleIssue,
        statuses: sampleStatuses,
        people,
        assignable: people,
        onChange: fn(),
        withReporter: true,
        trigger: (property) => <Chip label={property} />,
    },
    decorators: [
        (Story) => (
            <div className="flex gap-2 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Triggers = meta.story({})

export const PicksAStatus = meta.story({})

export const WithoutReporter = meta.story({
    args: { withReporter: false },
})

export const ReporterOnly = meta.story({
    render: (args) => (
        <ReporterPicker
            value={args.values.reporter_id}
            people={args.assignable}
            onChange={(reporter_id) => args.onChange({ reporter_id })}
        >
            <Chip label="reporter" />
        </ReporterPicker>
    ),
})

export const DelegateOnly = meta.story({
    render: (args) => (
        <DelegatePicker
            agents={[{ id: "agent-1", name: "Build Agent", hue: "indigo", agent: true }]}
            onChange={(delegate_id) => args.onChange({ delegate_id })}
        >
            <Chip label="delegate" />
        </DelegatePicker>
    ),
})
