import { useLiveQuery } from "@tanstack/react-db"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import type { StatusCategory } from "./issues-data"

export const RELATION_KINDS = ["blocks", "blocked_by", "related", "duplicate_of", "duplicates"] as const
export type RelationKind = (typeof RELATION_KINDS)[number]
export type AddableRelationKind = Exclude<RelationKind, "duplicates">

export type RelatedIssue = {
    issue_id: string
    project_id: string
    key: string
    title: string
    status_id: string
    category: StatusCategory
    deleted_at: string | null
}

export type Relation = { kind: RelationKind; issue: RelatedIssue }
export type RelationsData = { issue_id: string; relations: Relation[] }

const relationsPath = (slug: string, project_id: string, issue_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/issues/${issue_id}/relations`

function createRelationsCollection(slug: string, project_id: string, issue_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<RelationsData>({
        slug,
        model: "issue_relations",
        scope: issue_id,
        queryFn: async () => [
            await api<RelationsData>("GET", relationsPath(slug, project_id, issue_id), undefined, getToken),
        ],
        getKey: (view) => view.issue_id,
        accepts: (view) => view.issue_id === issue_id,
    })
}

const relationCollections = collectionCache((collection: ReturnType<typeof createRelationsCollection>) => collection)

const NO_RELATIONS: Relation[] = []

export function useIssueRelations(slug: string, project_id: string, issue_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = relationCollections(`${slug}:${issue_id}`, () =>
        createRelationsCollection(slug, project_id, issue_id, getToken),
    )
    const query = useLiveQuery(collection)
    const relations = query.data[0]?.relations ?? NO_RELATIONS

    const actions = useMemo(() => {
        const path = (kind: AddableRelationKind, other_issue_id: string) =>
            `${relationsPath(slug, project_id, issue_id)}/${kind}/${other_issue_id}`
        return {
            add: async (kind: AddableRelationKind, other_issue_id: string) =>
                collection.utils.writeUpsert(
                    await api<RelationsData>("PUT", path(kind, other_issue_id), undefined, getToken),
                ),
            remove: async (kind: AddableRelationKind, other_issue_id: string) => {
                await api<void>("DELETE", path(kind, other_issue_id), undefined, getToken)
                collection.utils.writeUpsert({
                    issue_id,
                    relations: (collection.get(issue_id)?.relations ?? []).filter(
                        (relation) => relation.kind !== kind || relation.issue.issue_id !== other_issue_id,
                    ),
                })
            },
        }
    }, [collection, slug, project_id, issue_id, getToken])

    return {
        relations,
        isLoading: query.isLoading,
        hasError: query.isLoadingError || query.isSyncError,
        retry: () =>
            void (query.isLoadingError ? collection.reload() : collection.utils.refetch()).catch(() => undefined),
        ...actions,
    }
}

const SEARCH_DEBOUNCE_MS = 200
const NO_ISSUES: RelatedIssue[] = []

export function useIssueSearch(slug: string, search: string, enabled: boolean) {
    const { getToken } = useAuthAdapter()
    const [debounced, setDebounced] = useState(search)
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(search), SEARCH_DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [search])
    const { data, isLoading, isError } = useQuery({
        queryKey: ["issue-search", slug, debounced],
        queryFn: () =>
            api<RelatedIssue[]>(
                "GET",
                `/api/workspaces/${encodeURIComponent(slug)}/issues?q=${encodeURIComponent(debounced)}`,
                undefined,
                getToken,
            ),
        enabled,
        placeholderData: keepPreviousData,
    })
    return { issues: data ?? NO_ISSUES, isLoading, isError }
}

export type RelationGroup =
    | { kind: AddableRelationKind; title: string; addLabel: string }
    | { kind: "duplicates"; title: string }

export const RELATION_GROUPS: readonly RelationGroup[] = [
    { kind: "blocked_by", title: "Blocked by", addLabel: "Add blocker" },
    { kind: "blocks", title: "Blocks", addLabel: "Add blocked issue" },
    { kind: "related", title: "Related", addLabel: "Add related issue" },
    { kind: "duplicate_of", title: "Duplicate of", addLabel: "Mark as duplicate" },
    { kind: "duplicates", title: "Duplicates" },
]
