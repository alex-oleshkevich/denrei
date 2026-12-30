import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import type { CriterionStatus } from "@/commands/registry"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import type { CriterionData } from "./IssueCriteria"

export type CriteriaData = { issue_id: string; criteria: CriterionData[] }
export type CriterionChange = { text?: string; status?: CriterionStatus; position?: number }

const criteriaPath = (slug: string, project_id: string, issue_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/issues/${issue_id}/criteria`

function createCriteriaCollection(slug: string, project_id: string, issue_id: string, getToken: TokenGetter) {
    return createWorkspaceCollection<CriteriaData>({
        slug,
        model: "acceptance_criteria",
        scope: issue_id,
        queryFn: async () => [
            await api<CriteriaData>("GET", criteriaPath(slug, project_id, issue_id), undefined, getToken),
        ],
        getKey: (view) => view.issue_id,
        accepts: (view) => view.issue_id === issue_id,
    })
}

const criteriaCollections = collectionCache((collection: ReturnType<typeof createCriteriaCollection>) => collection)

const NO_CRITERIA: CriterionData[] = []
const NO_EVIDENCE = { evidence_url: null, evidence_reference_id: null, evidence_note: null }

export function useIssueCriteria(slug: string, project_id: string, issue_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = criteriaCollections(`${slug}:${issue_id}`, () =>
        createCriteriaCollection(slug, project_id, issue_id, getToken),
    )
    const query = useLiveQuery(collection)
    const criteria = query.data[0]?.criteria ?? NO_CRITERIA

    const actions = useMemo(() => {
        const path = criteriaPath(slug, project_id, issue_id)
        const writeExpected = (expected: (current: CriterionData[]) => CriterionData[]) => {
            const before = collection.get(issue_id)
            collection.utils.writeUpsert({ issue_id, criteria: expected(before?.criteria ?? []) })
            return before
        }
        const restoreAndFail = (before: CriteriaData | undefined, failure: unknown): never => {
            if (before) collection.utils.writeUpsert(before)
            void collection.utils.refetch()
            throw failure
        }

        return {
            add: async (text: string, restore?: Omit<CriterionData, "criterion_id" | "text"> & { position: number }) =>
                collection.utils.writeUpsert(await api<CriteriaData>("POST", path, { text, ...restore }, getToken)),
            change: async (criterion_id: string, change: CriterionChange) => {
                const before =
                    change.position === undefined
                        ? writeExpected((current) =>
                              current.map((criterion) =>
                                  criterion.criterion_id === criterion_id
                                      ? {
                                            ...criterion,
                                            ...change,
                                            ...(change.status && change.status !== "passed" && NO_EVIDENCE),
                                        }
                                      : criterion,
                              ),
                          )
                        : undefined
                try {
                    collection.utils.writeUpsert(
                        await api<CriteriaData>("PATCH", `${path}/${criterion_id}`, change, getToken),
                    )
                } catch (failure) {
                    restoreAndFail(before, failure)
                }
            },
            remove: async (criterion_id: string) => {
                const before = writeExpected((current) =>
                    current.filter((criterion) => criterion.criterion_id !== criterion_id),
                )
                try {
                    await api<void>("DELETE", `${path}/${criterion_id}`, undefined, getToken)
                } catch (failure) {
                    restoreAndFail(before, failure)
                }
            },
            retry: async () => {
                await collection.utils.refetch()
            },
        }
    }, [collection, slug, project_id, issue_id, getToken])

    return { criteria, isReady: query.isReady, isLoadingError: query.isLoadingError, ...actions }
}
