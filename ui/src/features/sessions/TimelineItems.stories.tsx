import { useState } from "react"
import { fn } from "storybook/test"
import { mockUploads } from "@/test/session-handlers"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import type { RunnerRef, SessionEntry } from "./sessions-data"
import { EntryView, type EntryViewProps, Thumbnail, WorkingRow } from "./timeline-items"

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

export const Prompt = meta.story({})

const longPromptEntry = (): SessionEntry => {
    const entry = entryOf("s1-e1")
    if (entry.kind !== "prompt") throw new Error("Sample entry is not a prompt")
    return { ...entry, text: Array.from({ length: 60 }, (_, line) => `Step ${line + 1} of the plan.`).join("\n") }
}

export const PromptLong = meta.story({
    args: { entry: longPromptEntry() },
})

export const PromptLongExpanded = meta.story({
    args: { entry: longPromptEntry() },
})

export const PromptWithAttachments = meta.story({
    args: { entry: entryOf("s1-e19") },
})

export const FileThumbnail = meta.story({
    render: () => <Thumbnail workspace="acme" fileId="file-a" />,
})

export const Reply = meta.story({ args: { entry: entryOf("s1-e6") } })

export const Thought = meta.story({
    args: { entry: entryOf("s1-e2") },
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
})

export const OptionsChange = meta.story({
    args: { entry: entryOf("s1-e18") },
})

const openQuestion = entryOf("s2-e3") as Extract<SessionEntry, { kind: "question" }>

export const Question = meta.story({
    args: { entry: openQuestion },
})

export const MultipleChoiceQuestion = meta.story({
    args: { entry: { ...openQuestion, multi_select: true } },
})

export const QuestionWithoutOptions = meta.story({
    args: { entry: { ...openQuestion, options: [], recommended: null } },
})

export const QuestionOffline = meta.story({
    args: { entry: openQuestion, runner: offline },
})

export const QuestionAnswered = meta.story({
    args: { entry: entryOf("s1-e13") },
})

export const QuestionAnsweredLong = meta.story({
    args: {
        entry: {
            ...openQuestion,
            question: `Which tests should I run for ${"src/client/authentication/".repeat(8)}?`,
            answer: {
                text: "Run the whole suite, and then run the sign-out flow twice on a phone. ".repeat(3),
                by: { user_id: "user-1", name: "Sample User" },
            },
        },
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
})

export const ProviderAccessDenied = meta.story({
    args: {
        entry: {
            kind: "error",
            entry_id: "provider-access",
            reason: "turn_failed",
            provider_error: "access",
            resets_at: null,
            at: resetsAt,
            sent_at: resetsAt,
        },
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
})

export const ErrorUsageLimit = meta.story({
    args: { entry: usageLimit },
})

export const ErrorContextFull = meta.story({
    args: { entry: entryOf("s5-e3") },
})

export const Stop = meta.story({
    args: {
        entry: {
            kind: "stop",
            entry_id: "e-stop",
            by: { user_id: "user-1", name: "Sample User" },
            holds_queue: true,
            is_pending: false,
            at: resetsAt,
            sent_at: resetsAt,
        },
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
})

export const Dark = meta.story({ args: { entry: openQuestion }, globals: { theme: "dark" } })
