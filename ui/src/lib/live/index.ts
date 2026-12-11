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
                const synced = new Set((queryClient.getQueryData<T[]>(queryKey) ?? []).map(getKey))
                const effective = lastChangePerId(changes).filter(({ action, id }) => action !== "D" || synced.has(id))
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

type CleanedUp = { on(event: "status:cleaned-up", listener: () => void): unknown }

export function collectionCache<T>(evictWith: (value: T) => CleanedUp) {
    const cache = new Map<string, T>()
    return (key: string, create: () => T): T => {
        const cached = cache.get(key)
        if (cached) return cached

        const value = create()
        evictWith(value).on("status:cleaned-up", () => cache.delete(key))
        cache.set(key, value)
        return value
    }
}

type LiveFetchOptions = {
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
    const patchRef = useRef(options?.patch)
    patchRef.current = options?.patch
    const modelNames = typeof model === "string" ? model : model.join(",")
    const queryKey = useMemo(
        () => workspaceQueryKey(slug, modelNames.split(",")[0] ?? "", scope ?? ""),
        [slug, modelNames, scope],
    )

    useEffect(() => {
        const unregister = modelNames.split(",").map((name) =>
            liveSync.register(
                slug,
                name,
                {
                    queryKey,
                    apply: async (changes) => {
                        if (patchRef.current) patchRef.current(name, changes)
                        else await client.invalidateQueries({ queryKey })
                    },
                },
                scope ?? "",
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
