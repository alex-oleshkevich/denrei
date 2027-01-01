import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef } from "react"
import type { Change } from "./frames"
import { liveSync, workspaceQueryKey } from "./sync"

export { useAgentChange, WithAgentChange } from "./agent-changes"
export { createWorkspaceCollection, deleteSynced, isSynced } from "./collection"
export { liveSync }

type CleanedUp = { on(event: "status:cleaned-up", listener: () => void): unknown; cleanup(): Promise<void> }

const collectionCaches = new Set<() => Promise<void>>()

export async function clearCollectionCaches() {
    await Promise.all([...collectionCaches].map((clear) => clear()))
}

export function collectionCache<T>(evictWith: (value: T) => CleanedUp) {
    const cache = new Map<string, T>()
    collectionCaches.add(async () => {
        const values = [...cache.values()]
        cache.clear()
        await Promise.all(values.map((value) => evictWith(value).cleanup()))
    })
    const get = (key: string, create: () => T): T => {
        const cached = cache.get(key)
        if (cached) return cached

        const value = create()
        evictWith(value).on("status:cleaned-up", () => {
            if (cache.get(key) === value) cache.delete(key)
        })
        cache.set(key, value)
        return value
    }
    return Object.assign(get, { peek: (key: string) => cache.get(key) })
}

type RowChange = Pick<Change, "action" | "id" | "data">

export function patchRows<Row extends object>(rows: Row[], changes: RowChange[], rowId: (row: Row) => string): Row[] {
    let next = rows
    for (const { action, id, data } of changes) {
        if (action === "D") next = next.filter((row) => rowId(row) !== id)
        else if (data) {
            const isKnown = next.some((row) => rowId(row) === id)
            next = isKnown ? next.map((row) => (rowId(row) === id ? { ...row, ...data } : row)) : [...next, data as Row]
        }
    }
    return next
}

const ownSyncs = new Set<string>()

/** This tab made the change and shows it already, so a query with `ownSaves` does not load it again. */
export const markOwnSync = (slug: string, syncId: number) => ownSyncs.add(`${slug}:${syncId}`)

type LiveFetchOptions = {
    /** Settles with the saves of this tab. Until then the server has older data, and which changes are its own is unknown. */
    ownSaves?: () => Promise<unknown>
    keepPrevious?: boolean
    retry?: (count: number, error: Error) => boolean
    patch?: (model: string, changes: Change[]) => void
    ignores?: (model: string, changes: Change[]) => boolean
}

export function useLiveFetch<T>(
    slug: string,
    model: string | readonly string[],
    scope: string | undefined,
    queryFn: () => Promise<T>,
    options?: LiveFetchOptions,
) {
    const client = useQueryClient()
    const optionsRef = useRef(options)
    optionsRef.current = options
    const modelNames = typeof model === "string" ? model : model.join(",")
    const queryKey = useMemo(
        () => workspaceQueryKey(slug, modelNames.split(",")[0] ?? "", scope ?? ""),
        [slug, modelNames, scope],
    )

    useEffect(() => {
        if (scope === undefined) return
        const unregister = modelNames.split(",").map((name) =>
            liveSync.register(
                slug,
                name,
                {
                    queryKey,
                    ignores: (changes) => optionsRef.current?.ignores?.(name, changes) ?? false,
                    apply: async (changes) => {
                        const { patch, ownSaves } = optionsRef.current ?? {}
                        if (patch) return patch(name, changes)
                        await ownSaves?.()
                        if (ownSaves && changes.every(({ syncId }) => ownSyncs.has(`${slug}:${syncId}`))) return
                        await client.invalidateQueries({ queryKey })
                    },
                },
                scope,
            ),
        )
        return () => {
            for (const stop of unregister) stop()
        }
    }, [slug, modelNames, scope, queryKey, client])

    return useQuery({
        queryKey,
        queryFn: async (context) => {
            if (options?.ownSaves) {
                await options.ownSaves()
                context.signal.throwIfAborted()
            }
            return queryFn()
        },
        enabled: scope !== undefined,
        placeholderData: options?.keepPrevious ? keepPreviousData : undefined,
        ...(options?.retry && { retry: options.retry }),
    })
}
