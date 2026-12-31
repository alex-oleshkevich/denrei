import { useCallback, useMemo, useRef } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { SessionSummary } from "@/features/sessions"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import type { IssueSpendProps } from "./IssueSpend"

export type IssueSpendData = Pick<SessionSummary, "tokens" | "cost_usd"> & { is_cost_partial: boolean }

type ProjectSpendData = IssueSpendData & { issue_id: string }

/** Skips the changes that leave the usage as it was: every streamed batch changes a running session. */
function useUnchangedSpend(issueId?: string) {
    const usageBySession = useRef(new Map<string, string>())
    return useCallback(
        (_model: string, changes: Change[]) => {
            const changed = changes.filter(({ id, data }) => {
                if (!data) return true
                const { issue, tokens, cost_usd } = data as Pick<SessionSummary, "issue" | "tokens" | "cost_usd">
                if (!issue || (issueId && issue.issue_id !== issueId)) return false

                const usage = JSON.stringify([tokens, cost_usd])
                const known = usageBySession.current.get(id) ?? JSON.stringify([null, null])
                usageBySession.current.set(id, usage)
                return usage !== known
            })
            return changed.length === 0
        },
        [issueId],
    )
}

export function useIssueSpend(workspace: string, issueKey: string, issueId: string): IssueSpendProps {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/issues/${issueKey}/spend`
    const ignores = useUnchangedSpend(issueId)
    const { data, isLoading, isError, refetch } = useLiveFetch(
        workspace,
        "agent_sessions",
        // The sessions of the issue already have the cache entry of the bare issue id.
        `spend:${issueId}`,
        () => api<IssueSpendData | null>("GET", path, undefined, getToken),
        { ignores },
    )
    const onRetry = useCallback(() => void refetch(), [refetch])

    return { spend: data ?? null, isLoading, hasError: isError, onRetry }
}

export function useProjectSpend(workspace: string, projectId: string): ReadonlyMap<string, IssueSpendData> {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/spend`
    const ignores = useUnchangedSpend()
    // Keyed by issue, so React Query keeps the object of each unchanged issue.
    const { data } = useLiveFetch(
        workspace,
        "agent_sessions",
        `spend:${projectId}`,
        async () => {
            const spend = await api<ProjectSpendData[]>("GET", path, undefined, getToken)
            return Object.fromEntries(spend.map((item) => [item.issue_id, item]))
        },
        { ignores },
    )

    return useMemo(() => new Map(Object.entries(data ?? {})), [data])
}

/** Shown as the title of the row's link, which covers the whole row. */
export function partialSpendHint(spend: IssueSpendData | undefined): string | undefined {
    return spend?.is_cost_partial ? "Some sessions did not report a cost." : undefined
}
