import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { workspaceQueryKey } from "@/lib/live/sync"
import { queryClient } from "@/lib/query-client"

const FACTS_MODEL = "facts"

export const FACT_KINDS = ["decision", "constraint", "user", "metric", "risk", "question"] as const

export type FactKind = (typeof FACT_KINDS)[number]

export type FactSource =
    | { kind: "issue"; issue_id: string; key: string; title: string }
    | { kind: "comment"; comment_id: string; issue_id: string; key: string }
    | { kind: "epic"; epic_id: string; title: string }

export type FactData = {
    fact_id: string
    project_id: string
    kind: FactKind
    text: string
    is_pinned: boolean
    author: { user_id: string; name: string }
    source: FactSource | null
    superseded_by: string | null
    created_at: string
    updated_at: string
}

export type FactInput = Pick<FactData, "kind" | "text"> & { supersedes_fact_id?: string }

export type FactChange = Partial<Pick<FactData, "kind" | "text" | "is_pinned">>

const factsPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/facts`

function createFactCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const { saveInOrder, isLatestSave } = createSaveQueue<FactData>()
    const facts = createWorkspaceCollection<FactData>({
        slug,
        model: FACTS_MODEL,
        scope: project_id,
        queryFn: () => api<FactData[]>("GET", factsPath(slug, project_id), undefined, getToken),
        getKey: (fact) => fact.fact_id,
        accepts: (fact) => fact.project_id === project_id,
        onDelete: async ({ transaction }) => {
            await Promise.all(
                transaction.mutations.map(({ key }) =>
                    api("DELETE", `${factsPath(slug, project_id)}/${key}`, undefined, getToken),
                ),
            )
        },
    })
    return { facts, saveInOrder, isLatestSave }
}

const factCollections = collectionCache((collection: ReturnType<typeof createFactCollection>) => collection.facts)

export function useProjectFacts(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = factCollections(`${slug}:${project_id}`, () => createFactCollection(slug, project_id, getToken))
    const query = useLiveQuery(collection.facts)

    const facts = useMemo(
        () =>
            [...query.data].sort(
                (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at),
            ),
        [query.data],
    )
    const actions = useMemo(() => {
        const { facts: factCollection, saveInOrder, isLatestSave } = collection
        return {
            createFact: async (input: FactInput) => {
                const created = await api<FactData>("POST", factsPath(slug, project_id), input, getToken)
                factCollection.utils.writeUpsert(created)
                const replaced = input.supersedes_fact_id && factCollection.get(input.supersedes_fact_id)
                if (replaced) factCollection.utils.writeUpsert({ ...replaced, superseded_by: created.fact_id })
            },
            updateFact: async (fact_id: string, change: FactChange) => {
                const save = saveInOrder(fact_id, () =>
                    api<FactData>("PATCH", `${factsPath(slug, project_id)}/${fact_id}`, change, getToken),
                )
                const fact = await save
                if (isLatestSave(fact_id, save)) factCollection.utils.writeUpsert(fact)
            },
            deleteFact: (fact_id: string) => factCollection.delete(fact_id).when("settled"),
        }
    }, [collection, slug, project_id, getToken])

    return {
        facts,
        isLoading: query.isLoading,
        error:
            query.isSyncError || query.isLoadingError
                ? queryClient.getQueryState(workspaceQueryKey(slug, FACTS_MODEL, project_id))?.error
                : undefined,
        retry: () => void collection.facts.utils.refetch(),
        ...actions,
    }
}
