import { useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import type { RunnerRef, SessionEntry } from "./sessions-data"
import { EntryView, type EntryViewProps, WorkingRow } from "./timeline-items"
import { resetTime } from "./usage-format"

const entryOf = (entryId: string): SessionEntry => {
    for (const session of sampleSessionDetails) {
        const entry = session.entries.find((candidate) => candidate.entry_id === entryId)
        if (entry) return entry
    }
    throw new Error(`No sample entry ${entryId}`)
}

const online: RunnerRef = { runner_id: "runner-1", name: "laptop", is_online: true }
const offline: RunnerRef = { runner_id: "runner-3", name: "ci-box-3", is_online: false }
const usageLimit = entryOf("s4-e3")
const resetsAt = usageLimit.kind === "error" ? (usageLimit.resets_at as string) : ""

function StatefulRow(args: EntryViewProps) {
    const [open, setOpen] = useState(args.open)
    return (
        <EntryView
            {...args}
            open={open}
            onOpenChange={(entryId, next) => {
                args.onOpenChange(entryId, next)
                setOpen(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Sessions/TimelineItems",
    component: EntryView,
    tags: ["autodocs"],
    args: {
        entry: entryOf("s1-e1"),
        agentName: "Claude Code",
        runner: online,
        workspace: "acme",
        open: false,
        onOpenChange: fn(),
        onAnswer: fn(),
    },
    render: (args) => <StatefulRow {...args} />,
    beforeEach({ msw }) {
        msw.use(...mockUploads())
    },
    decorators: [
        (Story) => (
            <div className="@container max-w-xl p-4">
                <Story />
            </div>
        ),
    ],
})

export const Prompt = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/Login button does nothing on Safari 15/)).toBeVisible()
        await expect(canvas.getByText("Sample User")).toBeVisible()
    },
})

const longPromptEntry = (): SessionEntry => {
    const entry = entryOf("s1-e1")
    if (entry.kind !== "prompt") throw new Error("Sample entry is not a prompt")
    return { ...entry, text: Array.from({ length: 60 }, (_, line) => `Step ${line + 1} of the plan.`).join("\n") }
}

export const PromptLong = meta.story({
    args: { entry: longPromptEntry() },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("button", { name: "Show more" })).toBeVisible()
    },
})

export const PromptLongExpanded = meta.story({
    args: { entry: longPromptEntry() },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Show more" }))
        await expect(canvas.getByRole("button", { name: "Show less" })).toBeVisible()
    },
})

export const PromptWithAttachments = meta.story({
    args: { entry: entryOf("s1-e19") },
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.getByText("safari-15.png")).toBeVisible()
        await expect(canvas.getByText("console.log")).toBeVisible()
        await expect(canvas.getByText("3.3 KB")).toBeVisible()
        await waitFor(() => expect(canvasElement.querySelector("img")).not.toBeNull())
    },
})

export const PromptQueued = meta.story({
    args: { entry: entryOf("s3-e3"), runner: offline },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Waiting for Claude Code's runner.")).toBeVisible()
    },
})

export const PromptQueuedRunnerOnline = meta.story({
    args: { entry: entryOf("s3-e3"), runner: online },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Queued.")).toBeVisible()
    },
})

export const Reply = meta.story({ args: { entry: entryOf("s1-e6") } })

export const Thought = meta.story({
    args: { entry: entryOf("s1-e2") },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByText("Thought for 5s"))
        await expect(await canvas.findByText(/I will read the form first/)).toBeVisible()
    },
})

export const Thinking = meta.story({
    args: {
        entry: {
            kind: "thought",
            entry_id: "e-thinking",
            text: "",
            started_at: resetsAt,
            sent_at: resetsAt,
            ended_at: null,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Thinking…")).toBeVisible()
    },
})

export const OptionsChange = meta.story({
    args: { entry: entryOf("s1-e18") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/opus-4.5 high → sonnet-4.5 medium/)).toBeVisible()
        await expect(canvas.getByText(/^· /)).toBeVisible()
    },
})

export const Approval = meta.story({
    args: { entry: entryOf("s2-e3") },
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByText("Waiting for approval")).toBeVisible()
        await expect(canvas.getByText("Run `just test` in the project folder?")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: /Allow once/ }))
        await expect(args.onAnswer).toHaveBeenCalledWith("s2-e3", "allow_once")
    },
})

export const ApprovalOffline = meta.story({
    args: { entry: entryOf("s2-e3"), runner: offline },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Allow once/ })).toBeDisabled()
        await expect(canvas.getByText("Claude Code is offline. Answer when it connects.")).toBeVisible()
    },
})

export const ApprovalAllowed = meta.story({
    args: { entry: entryOf("s1-e13") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(/Approved: Allow once · /)).toBeVisible()
    },
})

export const ApprovalRejected = meta.story({
    args: {
        entry: {
            ...(entryOf("s2-e3") as Extract<SessionEntry, { kind: "approval" }>),
            answer: { option_id: "reject_once", by: { user_id: "user-1", name: "Sample User" } },
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Rejected: Reject · Sample User")).toBeVisible()
    },
})

export const ErrorTurnFailed = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-failed",
            reason: "turn_failed",
            resets_at: null,
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code could not finish the prompt. Send the prompt again.")).toBeVisible()
    },
})

export const ErrorAgentCrashed = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-crashed",
            reason: "agent_crashed",
            resets_at: null,
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code stopped unexpectedly. Send the prompt again.")).toBeVisible()
    },
})

export const ErrorMaxTokens = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-max_tokens",
            reason: "turn_failed",
            resets_at: null,
            stop_reason: "max_tokens",
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("The turn hit the agent's token limit.")).toBeVisible()
    },
})

export const ErrorMaxTurnRequests = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-max_turn_requests",
            reason: "turn_failed",
            resets_at: null,
            stop_reason: "max_turn_requests",
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("The turn hit the agent's request limit.")).toBeVisible()
    },
})

export const ErrorRefusal = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-refusal",
            reason: "turn_failed",
            resets_at: null,
            stop_reason: "refusal",
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Claude Code refused the prompt.")).toBeVisible()
    },
})

export const ErrorInterrupted = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "e-interrupted",
            reason: "turn_failed",
            resets_at: null,
            stop_reason: "interrupted",
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("The turn was interrupted. Send the prompt again.")).toBeVisible()
    },
})

export const ErrorUsageLimit = meta.story({
    args: { entry: usageLimit },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(`Usage limit reached. It resets at ${resetTime(resetsAt)}.`)).toBeVisible()
    },
})

export const ErrorContextFull = meta.story({
    args: { entry: entryOf("s5-e3") },
    play: async ({ canvas }) => {
        await expect(
            canvas.getByText("The context window is full. Send /compact or start a new session."),
        ).toBeVisible()
    },
})

export const Stop = meta.story({
    args: {
        entry: {
            kind: "stop",
            entry_id: "e-stop",
            by: { user_id: "user-1", name: "Sample User" },
            at: resetsAt,
            sent_at: resetsAt,
        },
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Sample User stopped the session")).toBeVisible()
    },
})

export const WorkingElapsed = meta.story({
    render: () => (
        <WorkingRow
            agentName="Claude Code"
            startedAt={new Date(Date.now() - 72_000).toISOString()}
            hasActivity
            now={Date.now()}
        />
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Working for 1m 12s")).toBeVisible()
    },
})

export const NoAnswerYet = meta.story({
    render: () => (
        <WorkingRow
            agentName="Claude Code"
            startedAt={new Date(Date.now() - 20_000).toISOString()}
            hasActivity={false}
            now={Date.now()}
        />
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No answer from Claude Code yet")).toBeVisible()
    },
})

export const Dark = meta.story({ args: { entry: entryOf("s2-e3") }, globals: { theme: "dark" } })
