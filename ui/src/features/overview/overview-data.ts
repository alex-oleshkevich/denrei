import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type LoopView, useLoopActions } from "@/features/loops"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import { workspaceQueryKey } from "@/lib/live/sync"

const LIVE_MODELS = [
    "overviews",
    "loops",
    "agent_sessions",
    "runners",
    "issues",
    "epics",
    "issue_pull_requests",
    "releases",
    "projects",
    "workspace_members",
] as const

type Placed = { heading?: string; aside?: boolean }

export type OverviewBlock =
    | { type: "list"; heading: string; items: { text: string; link?: string }[]; aside?: boolean }
    | (Placed & { type: "goals"; epic_ids: string[] })
    | (Placed & { type: "pull_requests"; pull_request_ids: string[] })
    | (Placed & { type: "releases"; release_ids: string[] })

export type Waiting =
    | {
          kind: "review"
          issue_key: string
          title: string
          project_key: string
          since: string
          pull_requests: { number: number; url: string }[]
      }
    | {
          kind: "answer"
          session_id: string
          question: string
          agent_name: string
          project_key: string | null
          since: string
      }

export type OverviewEpic = {
    epic_id: string
    project_key: string
    title: string
    state: "planned" | "in_progress" | "done"
    done_count: number
    total_count: number
}

export type OverviewPullRequest = {
    pull_request_id: string
    project_key: string
    title: string
    number: number
    url: string
    state: "draft" | "open" | "merged" | "closed"
    updated_at: string
}

export type OverviewRelease = {
    release_id: string
    project_key: string
    name: string
    target_date: string | null
    released_on: string | null
}

export type OverviewProject = { key: string; name: string; title: string }

export type OverviewView = {
    title: string | null
    blocks: OverviewBlock[]
    written_at: string | null
    loop: LoopView | null
    is_workspace_writer: boolean
    is_agent_offline: boolean
    waiting: Waiting[]
    epics: OverviewEpic[]
    pull_requests: OverviewPullRequest[]
    releases: OverviewRelease[]
    projects: OverviewProject[]
}

export type OverviewWriter = { agent_id: string; recurrence: string; starts_on: string; instructions: string }

const overviewPath = (slug: string, project_key?: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/overview${project_key ? `?project=${encodeURIComponent(project_key)}` : ""}`

const isShown = ({ id, data }: Change, { loop, waiting }: OverviewView) =>
    data?.status === "asking" ||
    data?.status === "error" ||
    (loop !== null && data?.loop_id === loop.loop_id) ||
    waiting.some((item) => item.kind === "answer" && item.session_id === id)

export function useOverview(slug: string, project_key?: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const queryKey = workspaceQueryKey(slug, "overviews", project_key ?? "")
    const query = useLiveFetch(
        slug,
        LIVE_MODELS,
        project_key ?? "",
        () => api<OverviewView>("GET", overviewPath(slug, project_key), undefined, getToken),
        {
            // A working agent changes its session with every line it writes.
            ignores: (model, changes) => {
                const overview = queryClient.getQueryData<OverviewView>(queryKey)
                return (
                    model === "agent_sessions" &&
                    overview !== undefined &&
                    !changes.some((change) => isShown(change, overview))
                )
            },
        },
    )

    return {
        overview: query.data,
        isLoading: query.isLoading,
        error: query.isError ? "Check your connection and try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function useOverviewActions(slug: string, project_key?: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const loopActions = useLoopActions(slug)

    return useMemo(() => {
        const queryKey = workspaceQueryKey(slug, "overviews", project_key ?? "")

        const save = async (writer: OverviewWriter) => {
            const overview = await api<OverviewView>("PUT", overviewPath(slug, project_key), writer, getToken)
            queryClient.setQueryData(queryKey, overview)
            return overview
        }

        const write = async (loop_id: string) => {
            const run = await loopActions.run(loop_id)
            await queryClient.invalidateQueries({ queryKey, exact: true })
            return run
        }

        return { save, write }
    }, [slug, project_key, getToken, queryClient, loopActions])
}
