import { fn } from "storybook/test"
import { sampleDeletedMembersSession, sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionList } from "./SessionList"
import type { SessionSummary } from "./sessions-data"
import { NO_PROJECT } from "./sessions-search"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }
const LONG_TITLE =
    "Investigate why the nightly export of every workspace's audit log fails only on the largest customer account"

const sessionNamed = (id: string) =>
    sampleSessionSummaries.find((session) => session.session_id === id) as SessionSummary

const meta = preview.meta({
    title: "Blocks/Sessions/SessionList",
    component: SessionList,
    args: {
        sessions: sampleSessionSummaries,
        isLoading: false,
        onRetry: fn(),
        workspace: "acme",
        search: {},
        query: "",
        onClearFilters: fn(),
    },
    decorators: [
        (Story) => (
            <div className="flex h-[640px] w-full flex-col overflow-auto py-2">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Loading = meta.story({
    args: { sessions: [], isLoading: true },
})

export const LoadError = meta.story({
    args: { sessions: [], error: "Could not load sessions. Try again." },
})

export const AskingTab = meta.story({
    args: { search: { status: "asking" } },
})

export const ClosedTab = meta.story({
    args: { search: { status: "closed" } },
})

export const ByProject = meta.story({
    args: { search: { project: "MOB" } },
})

export const ByAgent = meta.story({
    args: { search: { agent: sessionNamed("session-3").agent?.user_id } },
})

export const ByStartedBy = meta.story({
    args: { search: { started_by: sessionNamed("session-2").started_by?.user_id } },
})

export const NoMatch = meta.story({
    args: { search: { project: NO_PROJECT }, query: "safari" },
})

export const LongContent = meta.story({
    args: {
        sessions: [
            {
                ...sessionNamed("session-1"),
                title: LONG_TITLE,
                agent: { user_id: "long-agent", name: "Claude Code with a very long agent name" },
                model: "opus-4.5-extended-thinking",
            },
            ...sampleSessionSummaries,
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })

export const AgentMarks = meta.story({
    args: {
        sessions: [
            ...sampleSessionSummaries.slice(0, 3),
            {
                ...sessionNamed("session-1"),
                session_id: "session-x",
                agent: { user_id: "agent-x", name: "Review Bot" },
            },
        ],
    },
})

export const DeletedMembers = meta.story({
    args: { sessions: [...sampleSessionSummaries, sampleDeletedMembersSession], search: { status: "closed" } },
})
