import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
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
    const pageCountRef = useRef(1)
    const [olderState, setOlderState] = useState<OlderState>("idle")
    const history = useLiveFetch(slug, [ENVIRONMENTS, ISSUES], environment_id, async () => {
        const page = await api<DeploymentsPage>("GET", path, undefined, getToken)
        for (let count = 1; count < pageCountRef.current && page.next_cursor; count++) {
            const older = await api<DeploymentsPage>("GET", `${path}&cursor=${page.next_cursor}`, undefined, getToken)
            page.deployments.push(...older.deployments)
            page.next_cursor = older.next_cursor
        }
        return page
    })
    const showOlder = async () => {
        setOlderState("loading")
        pageCountRef.current += 1
        const { isError } = await history.refetch()
        if (isError) pageCountRef.current -= 1
        setOlderState(isError ? "failed" : "idle")
    }

    return { ...history, olderState, showOlder }
}

export function useIssueEnvironments(slug: string, issueKey: string, issueId: string) {
    const { getToken } = useAuthAdapter()
    const path = `${workspacePath(slug)}/issues/${issueKey}/environments`
    return useLiveFetch(slug, [ENVIRONMENTS, PULL_REQUESTS], issueId, () =>
        api<IssueEnvironmentData[]>("GET", path, undefined, getToken),
    )
}
