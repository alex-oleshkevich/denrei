import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectData } from "@/features/projects"
import type { MemberRef, SessionStatus } from "@/features/sessions"
import { ApiError, api } from "@/lib/api"
import { patchRows, useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"

const LIVE_MODELS = ["loops", "agent_sessions", "runners", "projects", "workspaces", "workspace_members"] as const

export type LastRun = { session_id: string; status: SessionStatus; started_at: string; is_runner_offline: boolean }

export type LoopSummary = {
    loop_id: string
    title: string
    description: string | null
    recurrence: string
    starts_on: string
    enabled: boolean
    next_run_at: string | null
    upcoming_runs: string[]
    agent: MemberRef | null
    project: ProjectData | null
    owner: MemberRef
    last_run: LastRun | null
    is_in_flight: boolean
    has_instructions: boolean
}

export type LoopView = LoopSummary & { instructions: string }

export type LoopChange = Partial<{
    title: string
    description: string | null
    instructions: string
    project_id: string | null
    agent_id: string | null
    owner_id: string
    recurrence: string
    starts_on: string
    enabled: boolean
}>

// One request at a time per loop, so a run never starts before the last save lands.
const loopRequests = createSaveQueue<unknown>()

const loopsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/loops`
const loopPath = (slug: string, loopId: string) => `${loopsPath(slug)}/${encodeURIComponent(loopId)}`

const isRunOf = (change: Change, loopId?: string) =>
    typeof change.data?.loop_id === "string" && (loopId === undefined || change.data.loop_id === loopId)

const loopIdOf = (loop: LoopSummary) => loop.loop_id

// The hub sends loop changes without data, so only a delete can be applied in place.
const needsRefetch = (change: Change) => change.action !== "D" && !change.data

export function useLoops(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const queryKey = workspaceQueryKey(slug, "loops", "")
    const query = useLiveFetch(
        slug,
        LIVE_MODELS,
        "",
        () => api<LoopSummary[]>("GET", loopsPath(slug), undefined, getToken),
        {
            patch: (model, changes) => {
                if (model === "loops" && !changes.some(needsRefetch))
                    return void queryClient.setQueryData<LoopSummary[]>(
                        queryKey,
                        (loops) => loops && patchRows(loops, changes, loopIdOf),
                    )
                if (model === "agent_sessions" && !changes.some((change) => isRunOf(change))) return
                void queryClient.invalidateQueries({ queryKey, exact: true })
            },
        },
    )

    return {
        loops: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load loops. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function useLoop(slug: string, loopId: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const queryKey = workspaceQueryKey(slug, "loops", loopId)
    const query = useLiveFetch(
        slug,
        LIVE_MODELS,
        loopId,
        () => api<LoopView>("GET", loopPath(slug, loopId), undefined, getToken),
        {
            retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
            patch: (model, changes) => {
                if (model === "loops") {
                    const own = changes.filter(({ id }) => id === loopId).at(-1)
                    if (!own) return
                    if (own.action === "D" || needsRefetch(own))
                        return void queryClient.invalidateQueries({ queryKey, exact: true })
                    return void queryClient.setQueryData<LoopView>(queryKey, (loop) => loop && { ...loop, ...own.data })
                }
                if (model === "agent_sessions" && !changes.some((change) => isRunOf(change, loopId))) return
                void queryClient.invalidateQueries({ queryKey, exact: true })
            },
        },
    )

    return {
        loop: query.data,
        isLoading: query.isLoading,
        notFound: query.error instanceof ApiError && query.error.status === 404,
        error: query.isError ? "Could not load the loop. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function useLoopActions(slug: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()

    return useMemo(() => {
        const listKey = workspaceQueryKey(slug, "loops", "")
        const inOrder = <Result>(loopId: string, send: () => Promise<Result>) =>
            loopRequests.saveInOrder(`${slug}:${loopId}`, send)

        const showLoop = (loop: LoopView) => {
            const { instructions, ...summary } = loop
            queryClient.setQueryData<LoopView>(workspaceQueryKey(slug, "loops", loop.loop_id), loop)
            queryClient.setQueryData<LoopSummary[]>(
                listKey,
                (loops) =>
                    loops &&
                    patchRows(loops, [{ model: "loops", id: loop.loop_id, action: "U", data: summary }], loopIdOf),
            )
        }

        const update = async (loopId: string, change: LoopChange) => {
            try {
                showLoop(await inOrder(loopId, () => api<LoopView>("PATCH", loopPath(slug, loopId), change, getToken)))
            } catch (failure) {
                void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "loops", loopId), exact: true })
                void queryClient.invalidateQueries({ queryKey: listKey, exact: true })
                throw failure
            }
        }

        const create = async (input: LoopChange) => {
            const loop = await api<LoopView>("POST", loopsPath(slug), input, getToken)
            showLoop(loop)
            return loop
        }

        const run = (loopId: string) =>
            loopRequests.sendAfterSaves(`${slug}:${loopId}`, () =>
                api<{ session_id: string }>("POST", `${loopPath(slug, loopId)}/runs`, {}, getToken),
            )

        const duplicate = async (loopId: string) => {
            const copy = await loopRequests.sendAfterSaves(`${slug}:${loopId}`, () =>
                api<LoopView>("POST", `${loopPath(slug, loopId)}/duplicate`, {}, getToken),
            )
            showLoop(copy)
            return copy
        }

        const remove = async (loopId: string) => {
            await inOrder(loopId, () => api<void>("DELETE", loopPath(slug, loopId), undefined, getToken))
            queryClient.removeQueries({ queryKey: workspaceQueryKey(slug, "loops", loopId), exact: true })
            queryClient.setQueryData<LoopSummary[]>(listKey, (loops) =>
                loops?.filter((loop) => loop.loop_id !== loopId),
            )
        }

        return { create, update, run, duplicate, remove }
    }, [slug, getToken, queryClient])
}
