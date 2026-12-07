import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@denrei/kit/test/perf"
import { expect, fn, screen } from "storybook/test"
import { sampleIssue, sampleIssues, sampleLabels, sampleMembers, sampleStatuses } from "@/test/sample-data"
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
        projectKey: "MOB",
        issues: sampleIssues,
        statuses: sampleStatuses,
        people,
        assignable: people,
        labels: sampleLabels,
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

const labelIds = (...names: string[]) =>
    names.map((name) => sampleLabels.find((label) => label.name === name)?.label_id ?? "")

export const WithLabels = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Bug", "Frontend") } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^Labels:/ })).toHaveTextContent("BugFrontend")
    },
})

export const ArchivedLabelShowsButIsNotOffered = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Legacy") } },
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: /^Labels:/ })).toHaveTextContent("Legacy")
        await userEvent.keyboard("l")
        await expect(await screen.findByRole("option", { name: "Bug" })).toBeInTheDocument()
        await expect(screen.getByRole("option", { name: "iOS" })).toBeInTheDocument()
        await expect(screen.queryByRole("option", { name: /Legacy/ })).toBeNull()
        await expect(screen.queryByRole("option", { name: /Refunds/ })).toBeNull()

        await userEvent.click(screen.getByRole("option", { name: "Bug" }))
        await expect(args.onChange).toHaveBeenCalledWith({ label_ids: labelIds("Legacy", "Bug") })
    },
})

export const ManyLabelsWrap = meta.story({
    args: {
        issue: {
            ...issue,
            label_ids: labelIds("Bug", "Performance", "Frontend", "Backend", "iOS", "Legacy"),
        },
    },
})

export const NoLabels = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Add label" })).toBeVisible()
    },
})

/** A keystroke in the label search reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Add label" }))
        const input = (await screen.findByPlaceholderText("Add labels…")) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithLabelsDark = meta.story({ ...WithLabels.input, globals: { theme: "dark" } })

export const WithParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^MOB-11 / })).toBeVisible()
    },
})

export const PicksParent = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: "None" })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "None" }))
        await expect(screen.queryByRole("option", { name: /^MOB-12 / })).toBeNull()
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-11 / }))
        await expect(args.onChange).toHaveBeenCalledWith({ parent_id: sampleIssues[1]?.issue_id })
    },
})

export const ClearsParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /^MOB-11 / }))
        await userEvent.click(await screen.findByRole("option", { name: "No parent" }))
        await expect(args.onChange).toHaveBeenCalledWith({ parent_id: null })
    },
})
