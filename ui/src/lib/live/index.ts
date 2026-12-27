import { type QueryCollectionConfig, queryCollectionOptions } from "@tanstack/query-db-collection"
import { createCollection } from "@tanstack/react-db"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef } from "react"
import { queryClient } from "@/lib/query-client"
import type { Change } from "./frames"
import { createLiveSync, workspaceQueryKey } from "./sync"

export const liveSync = createLiveSync({ queryClient })

type WorkspaceCollectionOptions<T extends object> = {
    slug: string
    model: string
    scope?: string
    queryFn: () => Promise<T[]>
    getKey: (row: T) => string
    accepts?: (row: Partial<T>) => boolean
    onUpdate?: QueryCollectionConfig<T, () => Promise<T[]>, unknown, readonly unknown[], string>["onUpdate"]
    onDelete?: QueryCollectionConfig<T, () => Promise<T[]>, unknown, readonly unknown[], string>["onDelete"]
}

type SyncedCollection = {
    _state: { getAcceptedSyncedRow(key: string): unknown }
    utils: { writeBatch(callback: () => void): void; writeDelete(key: string): void }
}

export const isSynced = (collection: SyncedCollection, key: string) =>
    Boolean(collection._state.getAcceptedSyncedRow(key))

export function deleteSynced(collection: SyncedCollection, keys: string[]) {
    collection.utils.writeBatch(() => {
        for (const key of keys) if (isSynced(collection, key)) collection.utils.writeDelete(key)
    })
}

function lastChangePerId(changes: Change[]): Change[] {
    const latest = new Map<string, Change>()
    for (const change of changes) {
        latest.set(change.id, change)
    }
    return [...latest.values()]
}

export function createWorkspaceCollection<T extends object>({
    slug,
    model,
    scope,
    queryFn,
    getKey,
    accepts,
    onUpdate,
    onDelete,
}: WorkspaceCollectionOptions<T>) {
    const queryKey = workspaceQueryKey(slug, model, ...(scope ? [scope] : []))
    const collection = createCollection(
        queryCollectionOptions({
            queryKey,
            queryFn,
            queryClient,
            getKey,
            onUpdate,
            onDelete,
            retry: false,
        }),
    )

    const unregister = liveSync.register(
        slug,
        model,
        {
            queryKey,
            apply: async (changes) => {
                // TanStack DB rejects the whole batch on a duplicate key or a delete of a row it does not hold
                const effective = lastChangePerId(changes).filter(
                    ({ action, id }) => action !== "D" || isSynced(collection, id),
                )
                collection.utils.writeBatch(() => {
                    for (const { action, id, data } of effective) {
                        if (action === "D") collection.utils.writeDelete(id)
                        else if (data && (accepts?.(data as Partial<T>) ?? true))
                            collection.utils.writeUpsert(data as Partial<T>)
                    }
                })
            },
        },
        scope,
    )
    collection.on("status:cleaned-up", unregister)
    return collection
}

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
