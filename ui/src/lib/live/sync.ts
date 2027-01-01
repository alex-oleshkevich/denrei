import type { QueryClient } from "@tanstack/react-query"
import type { TokenGetter } from "@/lib/api"
import { queryClient as appQueryClient } from "@/lib/query-client"
import { markAgentChanges } from "./agent-changes"
import { type AgentWriter, type Change, parseFrame } from "./frames"
import { openLiveSocket, type SocketState } from "./socket"

export const OFFLINE_AFTER_MS = 5000

type LiveModel = {
    queryKey: readonly unknown[]
    ignores?: (changes: Change[]) => boolean
    /** A model that cannot show its rows at once gives `holdBack` the promise of the moment they show. */
    apply: (changes: Change[], holdBack: (shown: Promise<unknown>) => void) => Promise<void>
}

type ConnectOptions = {
    slug: string
    getToken: TokenGetter
    onState: (state: SocketState) => void
    onSessionEnded: () => void
    createSocket?: (url: string) => WebSocket
}

type LiveSyncOptions = {
    queryClient: QueryClient
    scheduleFrame?: (callback: () => void) => void
}

export const workspaceQueryKey = (slug: string, ...rest: string[]) => ["workspaces", slug, ...rest] as const

type Waiter = { syncId: number; resolve: () => void; reject: (error: Error) => void }
type DeltaFrame = { syncId: number; agent: AgentWriter | null; changes: Change[] }

export function createLiveSync({
    queryClient,
    scheduleFrame = (callback) => (document.hidden ? setTimeout(callback, 0) : requestAnimationFrame(() => callback())),
}: LiveSyncOptions) {
    const models = new Map<string, Set<LiveModel>>()
    const dirtyQueries = new Set<string>()
    const openWaiters = new Set<(opened: boolean) => void>()
    let waiters: Waiter[] = []
    let pending: DeltaFrame[] = []
    let lastSyncId: number | null = null
    let isOpen = false
    let downSince = Date.now()
    let openedAt = 0
    let firstHello = true
    let generation = 0

    const modelKey = (slug: string, model: string) => `${slug}/${model}`

    function register(slug: string, model: string, entry: LiveModel, scope = "") {
        const key = `${modelKey(slug, model)}/${scope}`
        const entries = models.get(key) ?? new Set<LiveModel>()
        entries.add(entry)
        models.set(key, entries)
        return () => {
            entries.delete(entry)
            if (entries.size === 0 && models.get(key) === entries) models.delete(key)
        }
    }

    function settleWaiters(upTo: number | null = lastSyncId) {
        const done = waiters.filter((waiter) => upTo !== null && waiter.syncId <= upTo)
        waiters = waiters.filter((waiter) => !done.includes(waiter))
        for (const waiter of done) waiter.resolve()
    }

    function rejectWaiters(message: string) {
        for (const waiter of waiters) waiter.reject(new Error(message))
        waiters = []
    }

    function waitFor(syncId: number): Promise<void> {
        if (lastSyncId !== null && syncId <= lastSyncId) return Promise.resolve()
        return new Promise((resolve, reject) => waiters.push({ syncId, resolve, reject }))
    }

    function waitForOpen(timeoutMs: number) {
        return new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => settle(false), timeoutMs)
            const settle = (opened: boolean) => {
                clearTimeout(timer)
                openWaiters.delete(settle)
                resolve(opened)
            }
            openWaiters.add(settle)
        })
    }

    async function confirmed(request: () => Promise<{ sync_id: number }>): Promise<void> {
        if (!isOpen) {
            const remaining = OFFLINE_AFTER_MS - (Date.now() - downSince)
            if (remaining <= 0 || !(await waitForOpen(remaining))) {
                throw new Error("You are offline. Changes are not saved.")
            }
        }
        const { sync_id } = await request()
        await waitFor(sync_id)
    }

    function refetchWorkspace(slug: string, updatedBefore: number) {
        return queryClient.refetchQueries({
            type: "active",
            predicate: (query) =>
                query.queryKey[0] === "workspaces" &&
                query.queryKey[1] === slug &&
                query.state.dataUpdatedAt < updatedBefore,
        })
    }

    async function flush(slug: string) {
        const batch = pending
        const batchGeneration = generation
        pending = []
        // Marked before the changes reach the screen, so each row knows the writer when it renders them. The writes
        // below run in microtasks, so by the next frame they have rendered, except the rows that a model holds back.
        const settle = markAgentChanges(batch)
        const held: Promise<unknown>[] = []
        const holdBack = (shown: Promise<unknown>) => void held.push(shown)
        scheduleFrame(() => void Promise.allSettled(held).then(() => scheduleFrame(settle)))
        const byModel = new Map<string, Change[]>()
        for (const change of batch.flatMap((frame) => frame.changes)) {
            const changes = byModel.get(change.model)
            if (changes) changes.push(change)
            else byModel.set(change.model, [change])
        }

        try {
            await Promise.all(
                [...byModel].map(async ([model, changes]) => {
                    const prefix = `${modelKey(slug, model)}/`
                    const entries = [...models].filter(([key]) => key.startsWith(prefix)).flatMap(([, set]) => [...set])
                    await Promise.all(
                        entries.map(async (entry) => {
                            if (entry.ignores?.(changes)) return
                            if (queryClient.isFetching({ queryKey: entry.queryKey, exact: true }) > 0) {
                                dirtyQueries.add(JSON.stringify(entry.queryKey))
                            }
                            await Promise.resolve()
                                .then(() => entry.apply(changes, holdBack))
                                .catch(() => queryClient.refetchQueries({ queryKey: entry.queryKey, exact: true }))
                        }),
                    )
                }),
            )
        } finally {
            if (batchGeneration === generation) {
                for (const frame of batch) lastSyncId = Math.max(lastSyncId ?? 0, frame.syncId)
                settleWaiters()
            }
        }
    }

    function handleMessage(slug: string, data: unknown) {
        const frame = parseFrame(data)
        if (!frame) return

        if (frame.type === "delta") {
            pending.push(frame)
            if (pending.length === 1) {
                const frameGeneration = generation
                scheduleFrame(() => {
                    if (frameGeneration === generation) void flush(slug)
                })
            }
            return
        }

        const frameGeneration = generation
        const applied = pending.length > 0 ? flush(slug) : Promise.resolve()
        void applied
            .then(() => {
                if (frameGeneration !== generation) return
                const behind = frame.type === "resync" || (lastSyncId !== null && frame.syncId > lastSyncId)
                const isFirstHello = frame.type === "hello" && firstHello
                if (frame.type === "hello") firstHello = false
                if (behind) return refetchWorkspace(slug, Number.POSITIVE_INFINITY)
                if (isFirstHello) return refetchWorkspace(slug, openedAt)
            })
            .finally(() => {
                if (frameGeneration !== generation) return
                if (frame.type === "resync") return settleWaiters(Number.POSITIVE_INFINITY)
                lastSyncId = Math.max(lastSyncId ?? 0, frame.syncId)
                settleWaiters()
            })
    }

    function handleState(state: SocketState) {
        if (state === "open") {
            isOpen = true
            openedAt = Date.now()
            for (const settle of [...openWaiters]) settle(true)
            return
        }
        if (isOpen) downSince = Date.now()
        isOpen = false
        if (state === "forbidden") {
            for (const settle of [...openWaiters]) settle(false)
            rejectWaiters("Access to live updates was denied")
        }
    }

    function connect({ slug, getToken, onState, onSessionEnded, createSocket }: ConnectOptions): () => void {
        generation++
        lastSyncId = null
        firstHello = true
        downSince = Date.now()
        const stopWatching = queryClient.getQueryCache().subscribe((event) => {
            const { query } = event
            if (event.type !== "updated" || query.state.fetchStatus !== "idle") return
            if (dirtyQueries.delete(JSON.stringify(query.queryKey))) {
                void queryClient.refetchQueries({ queryKey: query.queryKey, exact: true })
            }
        })
        const { close } = openLiveSocket({
            url: `/api/workspaces/${encodeURIComponent(slug)}/ws`,
            getToken,
            createSocket,
            onSessionEnded,
            onMessage: (data) => handleMessage(slug, data),
            onState: (state) => {
                handleState(state)
                onState(state)
            },
        })

        return () => {
            generation++
            close()
            stopWatching()
            isOpen = false
            pending = []
            dirtyQueries.clear()
            for (const settle of [...openWaiters]) settle(false)
            rejectWaiters("Live sync stopped")
        }
    }

    return { register, connect, confirmed, waitFor }
}

export const liveSync = createLiveSync({ queryClient: appQueryClient })
