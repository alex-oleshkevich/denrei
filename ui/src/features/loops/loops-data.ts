import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { type CurrentUser, meQueryKey } from "@/auth/queries"
import type { ProjectData } from "@/features/projects"
import type { MemberRef, SessionStatus } from "@/features/sessions"
import { ApiError, api } from "@/lib/api"
import { patchRows, useLiveFetch } from "@/lib/live"
import type { Change } from "@/lib/live/frames"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"

const UNPROCESSABLE = 422
const TEXT_FIELDS = ["title", "description", "instructions"] as const
const LIVE_MODELS = ["loops", "agent_sessions", "runners", "projects", "workspaces", "workspace_members"] as const

type LastRun = { session_id: string; status: SessionStatus; started_at: string; is_runner_offline: boolean }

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
// The text the server has not confirmed yet, by loop.
const unsavedText = new Map<string, LoopChange>()
// Bound to its author, so the next user of this tab never sends it.
const textKey = (queryClient: QueryClient, slug: string, loopId: string) =>
    `${queryClient.getQueryData<CurrentUser>(meQueryKey)?.user_id}:${slug}:${loopId}`

const keepText = (key: string, change: LoopChange) => {
    for (const field of TEXT_FIELDS) {
        if (field in change) unsavedText.set(key, { ...unsavedText.get(key), [field]: change[field] })
    }
}

// A field typed again since it was sent stays.
const dropText = (key: string, sent: LoopChange, fields: readonly string[]) => {
    const text = { ...unsavedText.get(key) }
    for (const field of TEXT_FIELDS) {
        if (fields.includes(field) && text[field] === sent[field]) delete text[field]
    }
    if (Object.keys(text).length > 0) unsavedText.set(key, text)
    else unsavedText.delete(key)
}

export const isRefusal = (failure: unknown): failure is ApiError =>
    failure instanceof ApiError && failure.status === UNPROCESSABLE

const loopsPath = (slug: string) => `/api/workspaces/${encodeURIComponent(slug)}/loops`
const loopPath = (slug: string, loopId: string) => `${loopsPath(slug)}/${encodeURIComponent(loopId)}`

const isRunOf = (change: Change, loopId?: string) =>
    typeof change.data?.loop_id === "string" && (loopId === undefined || change.data.loop_id === loopId)

const loopIdOf = (loop: LoopSummary) => loop.loop_id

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
                // The hub sends loop changes without data, so only a delete can be applied in place.
                if (model === "loops" && changes.every(({ action }) => action === "D"))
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
        async () => {
            // Between two saves the server still has the older text.
            await loopRequests.settled(`${slug}:${loopId}`)
            const loop = await api<LoopView>("GET", loopPath(slug, loopId), undefined, getToken)
            return { ...loop, ...unsavedText.get(textKey(queryClient, slug, loopId)) }
        },
        {
            retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
            patch: (model, changes) => {
                if (model === "loops" && !changes.some(({ id }) => id === loopId)) return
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
        const keyOf = (loopId: string) => textKey(queryClient, slug, loopId)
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

        const showEnabled = (loopId: string, enabled: boolean) => {
            queryClient.setQueryData<LoopView>(
                workspaceQueryKey(slug, "loops", loopId),
                (loop) => loop && { ...loop, enabled },
            )
            queryClient.setQueryData<LoopSummary[]>(listKey, (loops) =>
                loops?.map((loop) => (loop.loop_id === loopId ? { ...loop, enabled } : loop)),
            )
        }

        // Built when the queue reaches it, so the newest text always wins.
        const patch = async (loopId: string, change: LoopChange) => {
            const key = keyOf(loopId)
            const body = { ...change, ...unsavedText.get(key) }
            try {
                const loop = await api<LoopView>("PATCH", loopPath(slug, loopId), body, getToken)
                dropText(key, body, TEXT_FIELDS)
                return loop
            } catch (failure) {
                if (isRefusal(failure)) dropText(key, body, Object.keys(failure.fields))
                throw failure
            }
        }

        const sendUnsaved = async (loopId: string) => (unsavedText.has(keyOf(loopId)) ? patch(loopId, {}) : undefined)

        const showSaved = async (loopId: string, save: Promise<LoopView | undefined>) => {
            const loop = await save
            if (loop && loopRequests.isLatestSave(`${slug}:${loopId}`, save)) showLoop(loop)
            else void queryClient.invalidateQueries({ queryKey: workspaceQueryKey(slug, "loops", loopId), exact: true })
        }

        const update = async (loopId: string, change: LoopChange) => {
            const queryKey = workspaceQueryKey(slug, "loops", loopId)
            keepText(keyOf(loopId), change)
            // Queued first: cancelling can start a refetch at once, which must wait for this save.
            const save = inOrder(loopId, () => patch(loopId, change))
            void queryClient.cancelQueries({ queryKey, exact: true })
            if (change.enabled !== undefined) showEnabled(loopId, change.enabled)
            try {
                await showSaved(loopId, save)
            } catch (failure) {
                if (change.enabled !== undefined) showEnabled(loopId, !change.enabled)
                queryClient.setQueryData<LoopView>(
                    queryKey,
                    (loop) => loop && { ...loop, ...unsavedText.get(keyOf(loopId)) },
                )
                void queryClient.invalidateQueries({ queryKey, exact: true })
                void queryClient.invalidateQueries({ queryKey: listKey, exact: true })
                throw failure
            }
        }

        const resend = async (loopId: string) => {
            if (!unsavedText.has(keyOf(loopId))) return
            await showSaved(
                loopId,
                inOrder(loopId, () => sendUnsaved(loopId)),
            )
        }

        const create = async (input: LoopChange) => {
            const loop = await api<LoopView>("POST", loopsPath(slug), input, getToken)
            showLoop(loop)
            return loop
        }

        const run = (loopId: string) =>
            loopRequests.sendAfterSaves(`${slug}:${loopId}`, async () => {
                await sendUnsaved(loopId)
                return api<{ session_id: string }>("POST", `${loopPath(slug, loopId)}/runs`, {}, getToken)
            })

        const duplicate = async (loopId: string) => {
            const copy = await loopRequests.sendAfterSaves(`${slug}:${loopId}`, async () => {
                await sendUnsaved(loopId)
                return api<LoopView>("POST", `${loopPath(slug, loopId)}/duplicate`, {}, getToken)
            })
            showLoop(copy)
            return copy
        }

        const remove = async (loopId: string) => {
            await inOrder(loopId, async () => {
                await api<void>("DELETE", loopPath(slug, loopId), undefined, getToken)
                unsavedText.delete(keyOf(loopId))
            })
            queryClient.removeQueries({ queryKey: workspaceQueryKey(slug, "loops", loopId), exact: true })
            queryClient.setQueryData<LoopSummary[]>(listKey, (loops) =>
                loops?.filter((loop) => loop.loop_id !== loopId),
            )
        }

        return { create, update, resend, run, duplicate, remove }
    }, [slug, getToken, queryClient])
}
