import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type LoopView, useLoopActions } from "@/features/loops"
import { api } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"

const LIVE_MODELS = [
    "overviews",
    "loops",
    "agent_sessions",
    "runners",
    "issues",
    "epics",
    "pull_requests",
    "releases",
] as const

type Placed = { heading?: string; aside?: boolean }

export type OverviewBlock =
    | { type: "text"; text: string; aside?: boolean }
    | (Placed & { type: "news"; items: { text: string; at?: string }[] })
    | (Placed & { type: "goals"; epic_ids: string[] })
    | (Placed & { type: "pull_requests"; pull_request_ids: string[] })
    | (Placed & { type: "releases"; release_ids: string[] })

export type TextBlock = Extract<OverviewBlock, { type: "text" }>

export type Waiting =
    | {
          kind: "review"
          issue_key: string
          title: string
          project_key: string
          epic_id: string | null
          since: string
          pull_requests: { number: number; url: string }[]
      }
    | {
          kind: "answer"
          session_id: string
          title: string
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

export type OverviewView = {
    title: string | null
    blocks: OverviewBlock[]
    written_at: string | null
    author: { user_id: string; name: string } | null
    loop: LoopView | null
    is_workspace_writer: boolean
    waiting: Waiting[]
    epics: OverviewEpic[]
    pull_requests: OverviewPullRequest[]
    releases: OverviewRelease[]
}

export type OverviewWriter = { agent_id: string; recurrence: string; starts_on: string; instructions: string }

const overviewPath = (slug: string, project_key?: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/overview${project_key ? `?project=${encodeURIComponent(project_key)}` : ""}`

export function useOverview(slug: string, project_key?: string) {
    const { getToken } = useAuthAdapter()
    const query = useLiveFetch(slug, LIVE_MODELS, project_key ?? "", () =>
        api<OverviewView>("GET", overviewPath(slug, project_key), undefined, getToken),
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
