import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { ProjectData } from "@/features/projects"
import type { MemberRef, SessionStatus } from "@/features/sessions"
import { ApiError, api, apiErrorMessage } from "@/lib/api"
import { useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const PREVIEW_DEBOUNCE_MS = 250
const LIVE_MODELS = ["loops", "agent_sessions", "projects", "workspaces", "workspace_members"] as const

export type LastRun = { session_id: string; status: SessionStatus; started_at: string }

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
    updated_at: string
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

export type LoopInput = LoopChange & { title: string }

const loopSaves = createSaveQueue<LoopView>()

const loopsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/loops`
const loopPath = (slug: string, loopId: string) => `${loopsPath(slug)}/${encodeURIComponent(loopId)}`

// Only a loop's own runs change its last run and in-flight state; other session activity costs no refetch.
const hasRunOf = (changes: Change[], loopId: string) =>
    changes.some(({ data }) => data?.loop_id && (loopId === "" || data.loop_id === loopId))

function useLiveLoops<T>(slug: string, scope: string, path: string) {
    const { getToken } = useAuthAdapter()
    const queryClient = useQueryClient()
    const queryKey = workspaceQueryKey(slug, "loops", scope)

    return useLiveFetch(slug, LIVE_MODELS, scope, () => api<T>("GET", path, undefined, getToken), {
        retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
        patch: (model, changes) => {
            if (model === "agent_sessions" && !hasRunOf(changes, scope)) return
            void queryClient.invalidateQueries({ queryKey })
        },
    })
}

export function useLoops(slug: string) {
    const query = useLiveLoops<LoopSummary[]>(slug, "", loopsPath(slug))

    return {
        loops: query.data ?? [],
        isLoading: query.isLoading,
        error: query.isError ? "Could not load loops. Try again." : undefined,
        retry: () => void query.refetch(),
    }
}

export function useLoop(slug: string, loopId: string) {
    const query = useLiveLoops<LoopView>(slug, loopId, loopPath(slug, loopId))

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
        const allLoops = workspaceQueryKey(slug, "loops")
        const listKey = workspaceQueryKey(slug, "loops", "")
        const refreshList = () => queryClient.invalidateQueries({ queryKey: listKey, exact: true })

        const loopOf = (loopId: string) =>
            queryClient.getQueryData<LoopView>(workspaceQueryKey(slug, "loops", loopId)) ??
            queryClient.getQueryData<LoopSummary[]>(listKey)?.find((loop) => loop.loop_id === loopId)

        const patchLoop = (loopId: string, patch: Partial<LoopView>) => {
            const { instructions, ...summary } = patch
            queryClient.setQueryData<LoopView>(
                workspaceQueryKey(slug, "loops", loopId),
                (loop) => loop && { ...loop, ...patch },
            )
            queryClient.setQueryData<LoopSummary[]>(listKey, (loops) =>
                loops?.map((loop) => (loop.loop_id === loopId ? { ...loop, ...summary } : loop)),
            )
        }

        const update = async (loopId: string, change: LoopChange) => {
            const { project_id, agent_id, owner_id, ...fields } = change
            const before: Partial<LoopView> = loopOf(loopId) ?? {}
            const previous = Object.fromEntries(
                Object.keys(fields).map((name) => [name, before[name as keyof typeof fields]]),
            ) as Partial<LoopView>
            await queryClient.cancelQueries({ queryKey: allLoops })
            patchLoop(loopId, fields)

            const saveKey = `${slug}:${loopId}`
            const save = loopSaves.saveInOrder(saveKey, () =>
                api<LoopView>("PATCH", loopPath(slug, loopId), change, getToken),
            )
            try {
                const saved = await save
                if (loopSaves.isLatestSave(saveKey, save)) patchLoop(loopId, saved)
            } catch (failure) {
                if (loopSaves.isLatestSave(saveKey, save)) patchLoop(loopId, previous)
                throw failure
            }
        }

        const create = async (input: LoopInput) => {
            const loop = await api<LoopView>("POST", loopsPath(slug), input, getToken)
            void refreshList()
            return loop
        }

        const run = async (loopId: string) => {
            const started = await api<{ session_id: string }>("POST", `${loopPath(slug, loopId)}/runs`, {}, getToken)
            void queryClient.invalidateQueries({ queryKey: allLoops })
            return started
        }

        const duplicate = async (loopId: string) => {
            const copy = await api<LoopView>("POST", `${loopPath(slug, loopId)}/duplicate`, {}, getToken)
            void refreshList()
            return copy
        }

        const remove = async (loopId: string) => {
            await api<void>("DELETE", loopPath(slug, loopId), undefined, getToken)
            queryClient.removeQueries({ queryKey: workspaceQueryKey(slug, "loops", loopId), exact: true })
            void refreshList()
        }

        return { create, update, run, duplicate, remove }
    }, [slug, getToken, queryClient])
}

export type PreviewRequest = { recurrence: string; starts_on: string }

export function useRecurrencePreview(slug: string, timeZone: string, savedRuns?: readonly string[]) {
    const { getToken } = useAuthAdapter()
    const [request, setRequest] = useState<PreviewRequest>()
    const debounced = useDebouncedValue(request, PREVIEW_DEBOUNCE_MS)
    const preview = useQuery({
        queryKey: ["loop-preview", slug, timeZone, debounced],
        queryFn: () => api<{ upcoming_runs: string[] }>("POST", `${loopsPath(slug)}/preview`, debounced, getToken),
        enabled: request !== undefined && debounced !== undefined,
        retry: false,
    })
    const isPreviewed = request !== undefined && debounced === request
    const runs = request ? (isPreviewed ? preview.data?.upcoming_runs : undefined) : savedRuns
    const upcomingRuns = useMemo(() => runs?.map((run) => new Date(run)), [runs])
    const failure = isPreviewed ? preview.error : null
    const previewError = failure ? apiErrorMessage(failure) : undefined

    return { upcomingRuns, previewError, preview: setRequest }
}
