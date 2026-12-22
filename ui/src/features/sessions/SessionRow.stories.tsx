import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionRow } from "./SessionRow"
import type { SessionSummary } from "./sessions-data"

const sessionNamed = (id: string) =>
    sampleSessionSummaries.find((session) => session.session_id === id) as SessionSummary

const withContext = (used_tokens: number): SessionSummary => ({
    ...sessionNamed("session-1"),
    context: { used_tokens, window_tokens: 100 },
})

const meta = preview.meta({
    title: "Blocks/Sessions/SessionRow",
    component: SessionRow,
    args: { session: sessionNamed("session-1"), workspace: "acme" },
})

export const CostReported = meta.story({})

export const TokensOnly = meta.story({
    args: { session: { ...sessionNamed("session-1"), cost_usd: null } },
})

export const NothingKnown = meta.story({
    args: { session: sessionNamed("session-8") },
})

export const CodexNoUsage = meta.story({
    args: { session: sessionNamed("session-3") },
})

export const ContextNormal = meta.story({
    args: { session: withContext(31) },
})

export const ContextWarning = meta.story({
    args: { session: withContext(84) },
})

export const ContextFull = meta.story({
    args: { session: withContext(97) },
})

export const RunnerOffline = meta.story({
    args: { session: { ...sessionNamed("session-1"), runner: sessionNamed("session-3").runner } },
})

export const AgentLogos = meta.story({
    args: { session: sessionNamed("session-3") },
})

export const ClaudeLogo = meta.story({})

export const UnknownAgent = meta.story({
    args: { session: { ...sessionNamed("session-1"), agent: { user_id: "agent-x", name: "Review Bot" } } },
})
