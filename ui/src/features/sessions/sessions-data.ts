import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectData } from "@/features/projects"
import { ApiError, api } from "@/lib/api"
import { workspaceQueryKey } from "@/lib/live/sync"

export const SESSION_STATUSES = ["idle", "running", "asking", "error", "closed"] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]
export const OPEN_STATUSES: readonly SessionStatus[] = ["idle", "running", "asking", "error"]
export const NO_ANSWER_AFTER_MS = 10_000
export const CONTEXT_WARNING_PERCENT = 80
export const CONTEXT_FULL_PERCENT = 95
export const QUOTA_WARNING_PERCENT = 80
export const MAX_ATTACHMENTS_PER_MESSAGE = 10
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_TEXT_FILE_BYTES = 1024 * 1024
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const
export const TEXT_FILE_EXTENSIONS = [
    "md",
    "txt",
    "json",
    "csv",
    "log",
    "yaml",
    "yml",
    "toml",
    "xml",
    "html",
    "css",
    "sql",
    "sh",
    "ts",
    "tsx",
    "js",
    "jsx",
    "py",
    "rs",
    "go",
    "java",
    "kt",
    "rb",
    "php",
    "c",
    "h",
    "cpp",
    "hpp",
    "cs",
    "swift",
] as const

export type MemberRef = { user_id: string; name: string }
export type IssueRef = { issue_id: string; key: string; title: string }
export type RunnerRef = { runner_id: string; name: string; is_online: boolean }
export type Choice = { id: string; name: string }
export type RunnerChoice = RunnerRef & { models: Choice[]; efforts: Choice[] }
export type AgentChoice = MemberRef & { runners: RunnerChoice[] }

export type ContextUsage = { used_tokens: number; window_tokens: number }
export type TokenUsage = { input: number; output: number; cached_input: number }
export type QuotaWindow = {
    name: string
    used_percent: number | null
    resets_at: string | null
    state: "ok" | "warning" | "hit"
}
export type Quotas = { windows: QuotaWindow[]; reported_at: string }
export type SessionStep = { content: string; status: "pending" | "in_progress" | "completed" }
export type SlashCommand = { name: string; description: string }

export type SessionSummary = {
    session_id: string
    title: string
    status: SessionStatus
    agent: MemberRef
    runner: RunnerRef
    project: ProjectData | null
    issue: IssueRef | null
    started_by: MemberRef
    model: string | null
    effort: string | null
    context: ContextUsage | null
    tokens: TokenUsage | null
    cost_usd: number | null
    last_activity_at: string
}

export type AttachmentRef = { file_id: string; name: string; mime: string; size_bytes: number }
export type ToolKind =
    | "read"
    | "edit"
    | "delete"
    | "move"
    | "search"
    | "execute"
    | "think"
    | "fetch"
    | "switch_mode"
    | "other"
export type ToolStatus = "pending" | "in_progress" | "completed" | "failed"
export type ToolContent =
    | { type: "text"; text: string }
    | { type: "diff"; path: string; old_text: string | null; new_text: string }
export type ToolCall = {
    title: string
    kind: ToolKind
    status: ToolStatus
    content: ToolContent[]
    locations: { path: string; line: number | null }[]
    is_truncated: boolean
}
export type PermissionOption = {
    option_id: string
    name: string
    kind: "allow_once" | "allow_always" | "reject_once" | "reject_always"
}
export type ErrorReason = "turn_failed" | "agent_crashed" | "usage_limit" | "context_full"

export type SessionEntry =
    | {
          kind: "prompt"
          entry_id: string
          author: MemberRef
          text: string
          attachments: AttachmentRef[]
          is_queued: boolean
          at: string
      }
    | { kind: "reply"; entry_id: string; text: string; at: string }
    | { kind: "thought"; entry_id: string; text: string; started_at: string; ended_at: string | null }
    | { kind: "tool"; entry_id: string; tool: ToolCall; at: string }
    | {
          kind: "approval"
          entry_id: string
          title: string
          options: PermissionOption[]
          answer: { option_id: string; by: MemberRef } | null
          at: string
      }
    | { kind: "error"; entry_id: string; reason: ErrorReason; resets_at: string | null; at: string }
    | { kind: "options"; entry_id: string; by: MemberRef; before: string; after: string; at: string }
    | { kind: "stop"; entry_id: string; by: MemberRef; at: string }

export type SessionDetail = SessionSummary & {
    working_ms: number
    quotas: Quotas | null
    steps: SessionStep[]
    commands: SlashCommand[]
    has_earlier: boolean
    entries: SessionEntry[]
}

export type SendInput = { text: string; file_ids: string[] }
export type SessionOptions = { model: string | null; effort: string | null }
export type NewSessionInput = SendInput &
    SessionOptions & { project_id: string | null; agent_id: string; runner_id: string }

const workspacePath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}`

export function useSessions(slug: string) {
    const { getToken } = useAuthAdapter()
    const query = useQuery({
        queryKey: workspaceQueryKey(slug, "sessions"),
        queryFn: () => api<SessionSummary[]>("GET", `${workspacePath(slug)}/sessions`, undefined, getToken),
    })

    return {
        sessions: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load sessions. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function useSession(slug: string, sessionId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const base = `${workspacePath(slug)}/sessions/${encodeURIComponent(sessionId)}`
    const queryKey = workspaceQueryKey(slug, "sessions", sessionId)
    const query = useQuery({
        queryKey,
        queryFn: () => api<SessionDetail>("GET", base, undefined, getToken),
        retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    })
    const send = useMutation({
        mutationFn: ({ method, path, body }: { method: "POST" | "PATCH"; path: string; body?: unknown }) =>
            api<void>(method, `${base}${path}`, body ?? {}, getToken),
        onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    })

    return {
        session: query.data,
        isLoading: query.isLoading,
        notFound: query.error instanceof ApiError && query.error.status === 404,
        error: query.isError ? "Could not load the session. Try again." : undefined,
        retry: () => void query.refetch(),
        onSend: (input: SendInput) => send.mutateAsync({ method: "POST", path: "/messages", body: input }),
        onAnswer: (entryId: string, optionId: string) =>
            send.mutateAsync({
                method: "POST",
                path: `/approvals/${encodeURIComponent(entryId)}`,
                body: { option_id: optionId },
            }),
        onStop: () => send.mutateAsync({ method: "POST", path: "/stop" }),
        onSetOptions: (options: SessionOptions) => send.mutateAsync({ method: "PATCH", path: "", body: options }),
    }
}

export function useStartSession(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return async (input: NewSessionInput) => {
        const created = await api<{ session_id: string }>("POST", `${workspacePath(slug)}/sessions`, input, getToken)
        await queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "sessions") })
        return created
    }
}

export function useAgentChoices(slug: string) {
    const { getToken } = useAuthAdapter()
    const query = useQuery({
        queryKey: workspaceQueryKey(slug, "agent-choices"),
        queryFn: () => api<AgentChoice[]>("GET", `${workspacePath(slug)}/agent-choices`, undefined, getToken),
    })

    return { agents: query.data ?? [], isLoading: query.isLoading }
}

export type SessionPageSearch = Record<string, never>

export function parseSessionPageSearch(_search: Record<string, unknown>): SessionPageSearch {
    return {}
}
