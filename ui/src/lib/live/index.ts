import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef } from "react"
import type { Change } from "./frames"
import { liveSync, workspaceQueryKey } from "./sync"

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

export function patchRows<Row extends object>(rows: Row[], changes: Change[], rowId: (row: Row) => string): Row[] {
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

type LiveFetchOptions = {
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
    const patchRef = useRef(options?.patch)
    patchRef.current = options?.patch
    const ignoresRef = useRef(options?.ignores)
    ignoresRef.current = options?.ignores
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
                    ignores: (changes) => ignoresRef.current?.(name, changes) ?? false,
                    apply: async (changes) => {
                        if (patchRef.current) patchRef.current(name, changes)
                        else await client.invalidateQueries({ queryKey })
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
        queryFn,
        enabled: scope !== undefined,
        placeholderData: options?.keepPrevious ? keepPreviousData : undefined,
        ...(options?.retry && { retry: options.retry }),
    })
}
