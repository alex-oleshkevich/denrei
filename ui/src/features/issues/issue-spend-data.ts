import { useCallback, useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { IssueRef, SessionSummary } from "@/features/sessions"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import type { IssueSpendProps } from "./IssueSpend"

export type IssueSpendData = Pick<SessionSummary, "tokens" | "cost_usd"> & { is_cost_partial: boolean }

type ProjectSpendData = IssueSpendData & { issue_id: string }

function canChangeSpend({ data }: Change, issueId?: string) {
    if (!data) return true
    const changedId = (data.issue as IssueRef | null | undefined)?.issue_id
    // Usage is stored when a turn ends, and every streamed batch changes a running session.
    return data.status !== "running" && changedId !== undefined && (!issueId || changedId === issueId)
}

export function useIssueSpend(workspace: string, issueKey: string, issueId: string): IssueSpendProps {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/issues/${issueKey}/spend`
    const { data, isLoading, isError, refetch } = useLiveFetch(
        workspace,
        "agent_sessions",
        // The sessions of the issue already have the cache entry of the bare issue id.
        `spend:${issueId}`,
        () => api<IssueSpendData | null>("GET", path, undefined, getToken),
        { ignores: (_model, changes) => !changes.some((change) => canChangeSpend(change, issueId)) },
    )
    const onRetry = useCallback(() => void refetch(), [refetch])

    return { spend: data ?? null, isLoading, hasError: isError, onRetry }
}

export function useProjectSpend(workspace: string, projectId: string): ReadonlyMap<string, IssueSpendData> {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/spend`
    // Keyed by issue, so React Query keeps the object of each unchanged issue.
    const { data } = useLiveFetch(
        workspace,
        "agent_sessions",
        `spend:${projectId}`,
        async () => {
            const spend = await api<ProjectSpendData[]>("GET", path, undefined, getToken)
            return Object.fromEntries(spend.map((item) => [item.issue_id, item]))
        },
        { ignores: (_model, changes) => !changes.some((change) => canChangeSpend(change)) },
    )

    return useMemo(() => new Map(Object.entries(data ?? {})), [data])
}
