import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { liveSync, useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"

export type DeploymentStatus = "requested" | "running" | "succeeded" | "failed" | "canceled"

export type IssueRef = { issue_id: string; issue_key: string; title: string }

export type DeploymentData = {
    deployment_id: string
    environment_id: string
    status: DeploymentStatus
    ref: string | null
    sha: string | null
    error: string | null
    log_url: string | null
    actor_id: string | null
    created_at: string
    started_at: string | null
    finished_at: string | null
}

export type DeploymentDetail = DeploymentData & { issues: IssueRef[] }

export type DeploymentsPage = { deployments: DeploymentDetail[]; next_cursor: string | null }

export type EnvironmentData = {
    environment_id: string
    project_id: string
    name: string
    url: string | null
    /** Set for a preview only. */
    pull_request_url: string | null
    /** The issue of the preview's pull request, when Denrei knows the pull request. */
    issue: IssueRef | null
    latest_deployment: DeploymentData | null
    live_deployment: DeploymentData | null
    created_at: string
    updated_at: string
}

/** What the request for older deployments does. */
export type OlderState = "idle" | "loading" | "failed"

export type EnvironmentInput = Pick<EnvironmentData, "name" | "url">

export type IssueEnvironmentData = Pick<
    EnvironmentData,
    "environment_id" | "name" | "url" | "pull_request_url" | "latest_deployment"
> & { project_key: string }

const ENVIRONMENTS = "environments"
const ISSUES = "issues"
const PULL_REQUESTS = "issue_pull_requests"

const workspacePath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}`

const projectPath = (slug: string, project_id: string) => `${workspacePath(slug)}/projects/${project_id}`

export function useProjectEnvironments(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const client = useQueryClient()
    const path = `${projectPath(slug, project_id)}/environments`
    const query = useLiveFetch(slug, [ENVIRONMENTS, PULL_REQUESTS], project_id, () =>
        api<EnvironmentData[]>("GET", path, undefined, getToken),
    )
    const refresh = () => client.invalidateQueries({ queryKey: workspaceQueryKey(slug, ENVIRONMENTS, project_id) })

    const save = useMutation({
        mutationFn: ({ environment_id, input }: { environment_id?: string; input: Partial<EnvironmentInput> }) =>
            environment_id
                ? api<EnvironmentData>("PATCH", `${path}/${environment_id}`, input, getToken)
                : api<EnvironmentData>("POST", path, input, getToken),
        onSuccess: refresh,
    })
    const remove = useMutation({
        mutationFn: (environment_id: string) => api("DELETE", `${path}/${environment_id}`, undefined, getToken),
        onSuccess: refresh,
    })

    return { ...query, save, remove }
}

export function useEnvironmentDeployments(slug: string, project_id: string, environment_id: string) {
    const { getToken } = useAuthAdapter()
    const path = `${projectPath(slug, project_id)}/deployments?environment_id=${environment_id}`
    const client = useQueryClient()
    const history = useInfiniteQuery({
        queryKey: workspaceQueryKey(slug, ENVIRONMENTS, environment_id),
        queryFn: ({ pageParam }) =>
            api<DeploymentsPage>(
                "GET",
                pageParam ? `${path}&cursor=${encodeURIComponent(pageParam)}` : path,
                undefined,
                getToken,
            ),
        initialPageParam: "",
        getNextPageParam: (last) => last.next_cursor,
    })

    useEffect(() => {
        const queryKey = workspaceQueryKey(slug, ENVIRONMENTS, environment_id)
        const ids = new Set([environment_id])
        for (const page of history.data?.pages ?? [])
            for (const deployment of page.deployments) for (const issue of deployment.issues) ids.add(issue.issue_id)
        const unregister = [ENVIRONMENTS, ISSUES].map((model) =>
            liveSync.register(
                slug,
                model,
                {
                    queryKey,
                    apply: async (changes) => {
                        if (changes.some(({ id }) => ids.has(id))) await client.invalidateQueries({ queryKey })
                    },
                },
                environment_id,
            ),
        )
        return () => {
            for (const stop of unregister) stop()
        }
    }, [slug, environment_id, history.data, client])

    return history
}

export function useIssueEnvironments(slug: string, issueKey: string, issueId: string) {
    const { getToken } = useAuthAdapter()
    const path = `${workspacePath(slug)}/issues/${issueKey}/environments`
    return useLiveFetch(slug, [ENVIRONMENTS, PULL_REQUESTS], issueId, () =>
        api<IssueEnvironmentData[]>("GET", path, undefined, getToken),
    )
}
