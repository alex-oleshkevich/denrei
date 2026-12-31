import type {
    PullRequestChecks,
    PullRequestLinkProps,
    PullRequestState,
    PullRequestsGroupProps,
} from "@denrei/kit/components/app/pull-requests"
import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"

const MODEL = "issue_pull_requests"

type PullRequestData = {
    state: PullRequestState
    checks: PullRequestChecks | null
    number: number
    title: string
    link: string
    code_host_state: "active" | "suspended" | "disconnected"
}

type PullRequestsResponse = { issue_id: string; pull_requests: (PullRequestData & { pull_request_id: string })[] }

export type ProjectPullRequest = PullRequestData & { issue_id: string }

export function pullRequestLink(pullRequest: PullRequestData): PullRequestLinkProps {
    return {
        state: pullRequest.state,
        checks: pullRequest.checks,
        number: pullRequest.number,
        title: pullRequest.title,
        href: pullRequest.link,
        isLastKnown: pullRequest.code_host_state !== "active",
    }
}

export function useProjectPullRequests(workspace: string, projectId: string) {
    const { getToken } = useAuthAdapter()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/projects/${projectId}/pull-requests`
    // Keyed by issue, so React Query keeps the object of each unchanged pull request.
    const { data } = useLiveFetch(workspace, [MODEL, "code_hosts"], projectId, async () => {
        const pullRequests = await api<ProjectPullRequest[]>("GET", path, undefined, getToken)
        return Object.fromEntries(pullRequests.map((item) => [item.issue_id, pullRequestLink(item)]))
    })

    return useMemo(() => new Map(Object.entries(data ?? {})), [data])
}

export function useIssuePullRequests(workspace: string, issueKey: string, issueId: string): PullRequestsGroupProps {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const path = `/api/workspaces/${encodeURIComponent(workspace)}/issues/${issueKey}/pull-requests`
    const queryKey = workspaceQueryKey(workspace, MODEL, issueId)
    const { data, isLoading, isError, refetch } = useLiveFetch(
        workspace,
        [MODEL, "code_hosts"],
        issueId,
        () => api<PullRequestsResponse>("GET", path, undefined, getToken),
        {
            patch: (model, changes) => {
                if (model === "code_hosts") {
                    void client.invalidateQueries({ queryKey, exact: true })
                    return
                }
                const change = changes.filter((candidate) => candidate.id === issueId).at(-1)
                if (change?.data) client.setQueryData(queryKey, change.data)
            },
        },
    )
    const pullRequests = useMemo(
        () =>
            (data?.pull_requests ?? []).map((pullRequest) => ({
                id: pullRequest.pull_request_id,
                ...pullRequestLink(pullRequest),
            })),
        [data],
    )

    const onRetry = useCallback(() => void refetch(), [refetch])

    return { pullRequests, isLoading, hasError: isError, onRetry }
}
