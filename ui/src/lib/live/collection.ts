import { LEAVE_MS } from "@denrei/kit/components/app/agent-change"
import { type QueryCollectionConfig, queryCollectionOptions } from "@tanstack/query-db-collection"
import { createCollection } from "@tanstack/react-db"
import { queryClient } from "@/lib/query-client"
import { isAgentRemoval } from "./agent-changes"
import { type Change, hasEffect, isRemoval } from "./frames"
import { liveSync, workspaceQueryKey } from "./sync"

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

    const removals = new Map<string, ReturnType<typeof setTimeout>>()
    const write = ({ action, id, data }: Change) => {
        if (action === "D") {
            if (isSynced(collection, id)) collection.utils.writeDelete(id)
        } else if (data && (accepts?.(data as Partial<T>) ?? true)) collection.utils.writeUpsert(data as Partial<T>)
    }

    const unregister = liveSync.register(
        slug,
        model,
        {
            queryKey,
            apply: async (changes, holdBack) => {
                // TanStack DB rejects the whole batch on a duplicate key or a delete of a row it does not hold
                const effective = lastChangePerId(changes.filter(hasEffect))
                collection.utils.writeBatch(() => {
                    for (const change of effective) {
                        const { id } = change
                        // Only a later change with an effect on this row takes the place of a waiting removal.
                        clearTimeout(removals.get(id))
                        // A row an agent removed stays for its fade out.
                        if (isRemoval(change) && isAgentRemoval(model, id) && isSynced(collection, id))
                            removals.set(
                                id,
                                setTimeout(() => write(change), LEAVE_MS),
                            )
                        else write(change)
                    }
                })
                // While an optimistic update saves, the collection keeps these rows as its last pending transaction.
                const pending = collection._state.pendingSyncedTransactions.at(-1)
                if (pending) holdBack(pending.applied.promise)
            },
        },
        scope,
    )
    collection.on("status:cleaned-up", () => {
        unregister()
        for (const timer of removals.values()) clearTimeout(timer)
    })
    return collection
}
