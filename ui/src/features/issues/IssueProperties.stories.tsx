import { expect, fn, screen } from "storybook/test"
import { sampleIssue, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueProperties } from "./IssueProperties"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const issue = sampleIssue

const meta = preview.meta({
    title: "Blocks/Issues/Issue properties",
    component: IssueProperties,
    args: {
        issue,
        statuses: sampleStatuses,
        people,
        assignable: people,
        onChange: fn(),
    },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: /^Backlog/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ status_id: sampleStatuses[3]?.status_id })
    },
})

export const Unassigned = meta.story({ args: { issue: { ...issue, assignee_id: null, type: "task" } } })

export const ChangesAssignee = meta.story({
    args: { issue: { ...issue, assignee_id: null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Assign/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Grace Hopper/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ assignee_id: sampleMembers[1]?.user_id })
    },
})

export const HotkeyOpensStatus = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.keyboard("s")
        await expect(await screen.findByRole("option", { name: /Todo/ })).toBeInTheDocument()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
