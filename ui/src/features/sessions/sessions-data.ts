import type { ComposerCommand } from "@denrei/kit/components/app/composer"
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useEffectEvent } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { SendMode } from "@/commands/registry"
import type { ProjectData } from "@/features/projects"
import { ApiError, api } from "@/lib/api"
import { patchRows, useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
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
export type AgentChoice = MemberRef & { is_assistant?: boolean; runner: RunnerChoice | null }

export const agentNameOf = ({ agent }: { agent: MemberRef | null }) => agent?.name ?? "Deleted agent"
export const isRunnerOnline = (runner: RunnerRef | null) => runner?.is_online ?? false
export const isRunnerOffline = ({ runner, is_assistant }: Pick<SessionSummary, "runner" | "is_assistant">) =>
    !is_assistant && !isRunnerOnline(runner)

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

export type SessionSummary = {
    is_assistant?: boolean
    session_id: string
    title: string
    status: SessionStatus
    agent: MemberRef | null
    runner: RunnerRef | null
    project: ProjectData | null
    issue: IssueRef | null
    started_by: MemberRef | null
    loop_id: string | null
    model: string | null
    effort: string | null
    context: ContextUsage | null
    tokens: TokenUsage | null
    cost_usd: number | null
    started_at: string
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
export type StopReason = "max_tokens" | "max_turn_requests" | "refusal" | "interrupted"
export type ErrorReason = "turn_failed" | "agent_crashed" | "usage_limit" | "context_full"

export type TrackerView =
    | { kind: "unavailable" }
    | { kind: "issue"; project_id: string; issue_id: string }
    | { kind: "epic"; project_id: string; epic_id: string }
    | { kind: "release"; project_id: string; release_id: string }
    | { kind: "issues" | "kanban"; project_id: string; epic_id?: string; blocked?: boolean; focus_issue_id?: string }

type EntryBody =
    | {
          kind: "prompt"
          entry_id: string
          attached_plan_id?: string
          author: MemberRef
          text: string
          attachments: AttachmentRef[]
          is_queued: boolean
          queue_position: number
          steer: "requested" | "refused" | null
          at: string
      }
    | { kind: "reply"; entry_id: string; text: string; at: string }
    | { kind: "thought"; entry_id: string; text: string; started_at: string; ended_at: string | null }
    | {
          kind: "tool"
          entry_id: string
          tool: ToolCall
          at: string
          prompt_entry_id?: string
          tracker_view?: TrackerView
      }
    | {
          kind: "question"
          entry_id: string
          question: string
          options: { label: string; hint?: string | null }[]
          recommended: number | null
          answer: { text: string; by: MemberRef } | null
          at: string
      }
    | {
          kind: "error"
          entry_id: string
          reason: ErrorReason
          context_error?: string
          provider_error?: "access" | "configuration" | "rate_limit" | "timeout" | "interrupted" | "failed"
          resets_at: string | null
          stop_reason?: StopReason
          at: string
      }
    | { kind: "options"; entry_id: string; by: MemberRef; before: string; after: string; at: string }
    | { kind: "stop"; entry_id: string; by: MemberRef; holds_queue: boolean; is_pending: boolean; at: string }

export type SessionEntry = EntryBody & { sent_at: string | null }
export type PromptEntry = Extract<SessionEntry, { kind: "prompt" }>

export const queuedPrompts = (entries: readonly SessionEntry[]) =>
    entries.filter((entry): entry is PromptEntry => entry.kind === "prompt" && entry.sent_at === null)

export const waitingMessages = (entries: readonly SessionEntry[]) =>
    queuedPrompts(entries).sort((a, b) => a.queue_position - b.queue_position || a.entry_id.localeCompare(b.entry_id))

export const isQueueHeld = (entries: readonly SessionEntry[]) =>
    entries.some((entry) => entry.kind === "stop" && entry.holds_queue)

const sentTime = (entry: SessionEntry) => Date.parse(entry.sent_at ?? "")

export const sentEntries = (entries: SessionEntry[]) =>
    entries.filter((entry) => entry.sent_at !== null).sort((a, b) => sentTime(a) - sentTime(b))

export type SessionDetail = SessionSummary & {
    plan_id?: string | null
    working_ms: number
    quotas: Quotas | null
    steps: SessionStep[]
    commands: ComposerCommand[]
    has_earlier: boolean
    entries: SessionEntry[]
}

export type PromptContext = {
    /** Null leaves out the session's plan. An omitted field keeps it for plan chats. */
    plan_id?: string | null
    plan_item_ids?: string[]
    page_id?: string
    selected_text?: string
}

export type SendInput = PromptContext & {
    text: string
    file_ids: string[]
    mode?: SendMode
    /** The question that the text answers. */
    question_id?: string
}
/** The queue is on hold and something waits in it. */
export const canReleaseQueue = ({ status, entries }: SessionDetail) =>
    status !== "closed" && isQueueHeld(entries) && waitingMessages(entries).length > 0

export type MessageChange = { text: string; file_ids: string[] } | { position: number }
export type NewSessionInput = SendInput & { project_id?: string; agent_id: string }

const workspacePath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}`

type SessionsFilter = { projectKey: string } | { loopId: string }

function sessionsScope(filter?: SessionsFilter) {
    if (!filter) return { scope: "", query: "" }
    if ("projectKey" in filter)
        return { scope: `project:${filter.projectKey}`, query: `?project=${encodeURIComponent(filter.projectKey)}` }
    return { scope: `loop:${filter.loopId}`, query: `?loop_id=${encodeURIComponent(filter.loopId)}` }
}

function patchOnline(rows: SessionSummary[], changes: Change[]) {
    return rows.map((row) => {
        const state = changes.filter(({ id, data }) => id === row.runner?.runner_id && data).at(-1)?.data?.state
        if (!row.runner || !state) return row
        const is_online = state !== "starting" && state !== "disconnected"
        return { ...row, runner: { ...row.runner, is_online } }
    })
}

export function useSessions(slug: string, filter?: SessionsFilter) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const { scope, query: filterQuery } = sessionsScope(filter)
    const loopId = filter && "loopId" in filter ? filter.loopId : undefined
    const queryKey = workspaceQueryKey(slug, "agent_sessions", scope)
    const url = `${workspacePath(slug)}/sessions${filterQuery}`
    const query = useLiveFetch(
        slug,
        ["agent_sessions", "runners"],
        scope,
        () => api<SessionSummary[]>("GET", url, undefined, getToken),
        {
            patch: (model, changes) => {
                if (model === "runners") {
                    return void queryClient.setQueryData<SessionSummary[]>(
                        queryKey,
                        (rows) => rows && patchOnline(rows, changes),
                    )
                }
                if (loopId && !changes.some(({ data }) => data?.loop_id === loopId)) return
                if (scope) return void queryClient.invalidateQueries({ queryKey })
                queryClient.setQueryData<SessionSummary[]>(
                    queryKey,
                    (rows) =>
                        rows &&
                        patchRows(rows, changes, ({ session_id }) => session_id).sort((a, b) =>
                            b.last_activity_at.localeCompare(a.last_activity_at),
                        ),
                )
            },
        },
    )

    return {
        sessions: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load sessions. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

type LocalPrompts = { ids: string[]; forwarded?: boolean; opened?: string[] }

const localPrompts = (sessionId: string | undefined) => ["local-prompts", sessionId]

const attachingPrompt = (entries: SessionEntry[]) =>
    entries.find((entry): entry is PromptEntry => entry.kind === "prompt" && !!entry.attached_plan_id)

export function useWorkAreaRequests(
    session: SessionDetail | undefined,
    open: ((target: string | TrackerView) => void) | undefined,
    view: "dock" | "workspace" = "workspace",
) {
    const client = useQueryClient()
    const sessionId = session?.session_id
    const { data: sent } = useQuery<LocalPrompts>({ queryKey: localPrompts(sessionId), queryFn: skipToken })
    const attachment = session && attachingPrompt(session.entries)
    const planId = session?.plan_id ?? attachment?.attached_plan_id
    const dock = view === "dock"
    const ready = !!open && !(dock && sent?.forwarded)
    const show = useEffectEvent((target: string | TrackerView) => open?.(target))

    // Either the POST or the live entry can arrive first. Only the sending tab has both.
    useEffect(() => {
        if (!ready || !sent || !session) return
        const key = localPrompts(sessionId)
        if (client.getQueryData(key) !== sent) return
        const opened = new Set(sent.opened)
        const prompts = new Set(sent.ids)
        for (const entry of session.entries) {
            if (opened.has(entry.entry_id)) continue
            if (entry === attachment && planId && entry.attached_plan_id === planId && prompts.has(entry.entry_id))
                show(planId)
            else if (
                entry.kind === "tool" &&
                entry.tracker_view &&
                (entry.tool.status === "completed" || entry.tracker_view.kind === "unavailable") &&
                entry.prompt_entry_id &&
                prompts.has(entry.prompt_entry_id)
            )
                show(entry.tracker_view)
            else continue
            if (dock) {
                client.setQueryData<LocalPrompts>(key, { ...sent, forwarded: true })
                return
            }
            opened.add(entry.entry_id)
        }
        if (opened.size !== (sent.opened?.length ?? 0))
            client.setQueryData<LocalPrompts>(key, { ...sent, forwarded: false, opened: [...opened] })
    }, [client, sessionId, session, sent, attachment, planId, ready, dock])

    return planId
}

export function useSession(slug: string, sessionId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const base = `${workspacePath(slug)}/sessions/${encodeURIComponent(sessionId)}`
    const queryKey = workspaceQueryKey(slug, "agent_sessions", sessionId)
    const query = useLiveFetch(
        slug,
        ["agent_sessions", "session_entries", "runners", "loops"],
        sessionId,
        () => api<SessionDetail>("GET", base, undefined, getToken),
        {
            retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
            patch: (model, changes) => {
                if (model === "runners") return void queryClient.invalidateQueries({ queryKey })
                queryClient.setQueryData<SessionDetail>(queryKey, (detail) => {
                    if (!detail) return detail
                    if (model === "loops") {
                        const isLoopDeleted = changes.some(({ id, action }) => action === "D" && id === detail.loop_id)
                        return isLoopDeleted ? { ...detail, loop_id: null } : detail
                    }
                    if (model === "agent_sessions") {
                        const own = changes.filter(({ id, data }) => id === sessionId && data).at(-1)
                        return own?.data ? { ...detail, ...own.data } : detail
                    }
                    const own = changes.filter(({ action, data }) => action === "D" || data?.session_id === sessionId)
                    const entries = patchRows(detail.entries, own, ({ entry_id }) => entry_id)
                    return { ...detail, entries, plan_id: detail.plan_id ?? attachingPrompt(entries)?.attached_plan_id }
                })
            },
        },
    )
    const send = useMutation({
        mutationFn: async ({
            method,
            path,
            body,
        }: {
            method: "POST" | "PATCH" | "DELETE"
            path: string
            body?: unknown
        }) => {
            const entry = await api<SessionEntry | undefined>(method, `${base}${path}`, body ?? {}, getToken)
            if (method === "POST" && path === "/messages" && entry?.entry_id && query.data?.is_assistant)
                queryClient.setQueryData<LocalPrompts>(localPrompts(sessionId), (sent) => ({
                    ...sent,
                    ids: [...(sent?.ids ?? []), entry.entry_id],
                }))
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey }),
    })

    return {
        session: query.data,
        isSending: send.isPending,
        isLoading: query.isLoading,
        notFound: query.error instanceof ApiError && query.error.status === 404,
        error: query.isError ? "Could not load the session. Try again." : undefined,
        retry: () => void query.refetch(),
        onSend: (input: SendInput) => send.mutateAsync({ method: "POST", path: "/messages", body: input }),
        onAnswer: (entryId: string, text: string) =>
            send.mutateAsync({
                method: "POST",
                path: "/messages",
                body: { text, file_ids: [], question_id: entryId } satisfies SendInput,
            }),
        onSteer: (entry_id: string) =>
            send.mutateAsync({ method: "POST", path: `/messages/${encodeURIComponent(entry_id)}/steer` }),
        onChangeMessage: (entry_id: string, change: MessageChange) =>
            send.mutateAsync({ method: "PATCH", path: `/messages/${encodeURIComponent(entry_id)}`, body: change }),
        onRemoveMessage: (entry_id: string) =>
            send.mutateAsync({ method: "DELETE", path: `/messages/${encodeURIComponent(entry_id)}` }),
        onStop: () => send.mutateAsync({ method: "POST", path: "/stop" }),
        onRelease: () => send.mutateAsync({ method: "POST", path: "/release" }),
    }
}

export function useStartSession(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return async (input: NewSessionInput) => {
        const created = await api<{ session_id: string; prompt_entry_id?: string | null }>(
            "POST",
            `${workspacePath(slug)}/sessions`,
            input,
            getToken,
        )
        if (created.prompt_entry_id)
            queryClient.setQueryData<LocalPrompts>(localPrompts(created.session_id), { ids: [created.prompt_entry_id] })
        await queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "agent_sessions") })
        return created
    }
}

export function useAgentChoices(slug: string) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, ["agent-choices", "runners", "workspace_members"], "", () =>
        api<AgentChoice[]>("GET", `${workspacePath(slug)}/agent-choices`, undefined, getToken),
    )
    const { refetch } = query
    const retry = useCallback(() => void refetch(), [refetch])

    return {
        agents: query.data ?? [],
        agentsState: query.isError ? ("error" as const) : query.isLoading ? ("loading" as const) : ("ready" as const),
        retry,
    }
}
