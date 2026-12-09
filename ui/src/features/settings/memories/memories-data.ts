import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const MEMORIES_MODEL = "agent_memories"

export const MEMORY_KINDS = ["decision", "constraint", "user", "metric", "risk", "question"] as const

export type MemoryKind = (typeof MEMORY_KINDS)[number]

export type MemorySource =
    | { kind: "issue"; issue_id: string; key: string; title: string }
    | { kind: "comment"; comment_id: string; issue_id: string; key: string }
    | { kind: "epic"; epic_id: string; title: string }

export type MemoryData = {
    memory_id: string
    project_id: string
    kind: MemoryKind
    text: string
    is_pinned: boolean
    author: { user_id: string; name: string }
    source: MemorySource | null
    superseded_by: string | null
    created_at: string
    updated_at: string
}

const memoriesPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/memories`

function createMemoryCollection(slug: string, project_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<MemoryData>({
        slug,
        model: MEMORIES_MODEL,
        scope: project_id,
        queryFn: () => api<MemoryData[]>("GET", memoriesPath(slug, project_id), undefined, getToken),
        getKey: (memory) => memory.memory_id,
        accepts: (memory) => memory.project_id === project_id,
        onDelete: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key }) =>
                    api("DELETE", `${memoriesPath(slug, project_id)}/${key}`, undefined, getToken),
                ),
            )
        },
    })
}

const memoryCollections = collectionCache((collection: ReturnType<typeof createMemoryCollection>) => collection)

export function useProjectMemories(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = memoryCollections(`${slug}:${project_id}`, () =>
        createMemoryCollection(slug, project_id, getToken),
    )
    const query = useLiveQuery(collection)

    const memories = useMemo(
        () =>
            [...query.data].sort(
                (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at),
            ),
        [query.data],
    )

    return {
        memories,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, MEMORIES_MODEL, project_id))?.error
                : undefined,
        retry: () => void collection.utils.refetch(),
        deleteMemory: (memory_id: string) => collection.delete(memory_id).when("settled"),
    }
}
