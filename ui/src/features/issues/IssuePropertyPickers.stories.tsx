import { Chip } from "@denrei/kit/components/app/pills"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleIssue, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssuePropertyPickers, ReporterPicker } from "./IssuePropertyPickers"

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

export const Triggers = meta.story({
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "reporter" })).toBeVisible())
    },
})

export const PicksAStatus = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "status" }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ status_id: sampleStatuses[3]?.status_id })
    },
})

export const WithoutReporter = meta.story({
    args: { withReporter: false },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("button", { name: "assignee" })).toBeVisible())
        await expect(canvas.queryByRole("button", { name: "reporter" })).toBeNull()
    },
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
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "reporter" }))
        await userEvent.click((await screen.findAllByRole("option"))[1] as HTMLElement)
        await expect(args.onChange).toHaveBeenCalledOnce()
    },
})
