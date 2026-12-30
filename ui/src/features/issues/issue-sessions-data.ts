import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useRef } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type IssueRef, type MemberRef, patchOnline, type SessionSummary } from "@/features/sessions"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import { workspaceQueryKey } from "@/lib/live/sync"
import type { IssueSessionsProps } from "./IssueSessions"
import { reportIssueError } from "./issue-format"

export type IssueSessionData = SessionSummary & {
    since: string
    question: string | null
    is_waiting: boolean
    can_run_again: boolean
}

const MODEL = "agent_sessions"
const NO_SESSIONS: IssueSessionData[] = []

function isRefetchNeeded(rows: IssueSessionData[], issueId: string, model: string, { id, data }: Change) {
    if (model === "session_entries") {
        const isQueuedPrompt = data?.kind === "prompt" && data.sent_at === null
        return isQueuedPrompt && rows.some((row) => row.session_id === data.session_id)
    }
    const issue = data?.issue as IssueRef | null | undefined
    if (issue?.issue_id !== issueId && !rows.some((row) => row.session_id === id)) return false

    // Every streamed batch changes a running session.
    const agent = data?.agent as MemberRef | null | undefined
    const isStreaming =
        data?.status === "running" &&
        rows.some((row) => row.status === "running" && row.agent?.user_id === agent?.user_id)
    return !isStreaming
}

export function useIssueSessions(
    workspace: string,
    issueKey: string,
    issueId: string | undefined,
): Omit<IssueSessionsProps, "workspace" | "delegateId"> {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const base = `/api/workspaces/${encodeURIComponent(workspace)}`
    const queryKey = workspaceQueryKey(workspace, MODEL, issueId ?? "")
    const { data, isLoading, isError, refetch } = useLiveFetch(
        workspace,
        [MODEL, "session_entries", "runners"],
        issueId,
        () => api<IssueSessionData[]>("GET", `${base}/issues/${issueKey}/agents`, undefined, getToken),
        {
            patch: (model, changes) => {
                if (model === "runners") {
                    client.setQueryData<IssueSessionData[]>(queryKey, (rows) => rows && patchOnline(rows, changes))
                    return
                }
                const rows = client.getQueryData<IssueSessionData[]>(queryKey) ?? NO_SESSIONS
                if (changes.some((change) => isRefetchNeeded(rows, issueId ?? "", model, change))) {
                    void client.invalidateQueries({ queryKey, exact: true })
                }
            },
        },
    )

    const runningIds = useRef(new Set<string>())
    const onRunAgain = useCallback(
        async (sessionId: string) => {
            if (runningIds.current.has(sessionId)) return
            runningIds.current.add(sessionId)
            try {
                await api("POST", `${base}/sessions/${sessionId}/run-again`, {}, getToken)
            } catch (failure) {
                reportIssueError(failure, "Could not run the session again")
            }
            await client.invalidateQueries({ queryKey: workspaceQueryKey(workspace, MODEL, issueId ?? "") })
            runningIds.current.delete(sessionId)
        },
        [base, client, getToken, workspace, issueId],
    )
    const onRetry = useCallback(() => void refetch(), [refetch])

    return useMemo(
        () => ({ sessions: data ?? NO_SESSIONS, isLoading, hasError: isError, onRetry, onRunAgain }),
        [data, isLoading, isError, onRetry, onRunAgain],
    )
}
