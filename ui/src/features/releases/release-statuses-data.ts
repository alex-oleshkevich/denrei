import { createTransaction, useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { queryErrorOf, withStartedFill } from "@/features/issues/issues-data"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import { createSaveQueue } from "@/lib/live/save-queue"
import { RELEASE_STAGE, type ReleaseStage, type ReleaseStatusData } from "./release-parts"

const STATUSES_MODEL = "release_statuses"

export type ReleaseStatusView = {
    status_id: string
    project_id: string
    name: string
    category: ReleaseStage
    sort_order: number
}

export type AddableStage = Extract<ReleaseStage, "planning" | "stabilizing">

const CATEGORY_ORDER: readonly ReleaseStage[] = ["planning", "stabilizing", "released", "canceled"]

const statusesPath = (slug: string, project_id: string) =>
    `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/release-statuses`

function createStatusCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const statuses = createWorkspaceCollection<ReleaseStatusView>({
        slug,
        model: STATUSES_MODEL,
        scope: project_id,
        queryFn: () => api<ReleaseStatusView[]>("GET", statusesPath(slug, project_id), undefined, getToken),
        getKey: (status) => status.status_id,
        accepts: (status) => status.project_id === project_id,
    })
    const { saveInOrder } = createSaveQueue<unknown>()
    return { statuses, saveInOrder }
}

const statusCollections = collectionCache(
    (collection: ReturnType<typeof createStatusCollection>) => collection.statuses,
)

export function releaseStatusData(views: readonly ReleaseStatusView[]): ReleaseStatusData[] {
    const ordered = [...views].sort(
        (a, b) =>
            CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.sort_order - b.sort_order,
    )
    return withStartedFill(
        ordered.map(({ status_id, name, category, sort_order }) => ({
            ...RELEASE_STAGE[category],
            id: status_id,
            status_id,
            name,
            stage: category,
            sort_order,
        })),
    )
}

export function useReleaseStatuses(slug: string, project_id: string) {
    const { getToken } = useAuthAdapter()
    const collection = statusCollections(`${slug}:${project_id}`, () =>
        createStatusCollection(slug, project_id, getToken),
    )
    const query = useLiveQuery(collection.statuses)
    const statuses = useMemo(() => releaseStatusData(query.data), [query.data])
    // A project always has statuses, so an empty list means not loaded.
    const error =
        statuses.length === 0
            ? queryErrorOf(slug, project_id, STATUSES_MODEL, query.isSyncError || query.isLoadingError)
            : undefined

    const actions = useMemo(() => {
        const path = statusesPath(slug, project_id)
        const refetch = () => collection.statuses.utils.refetch()
        // Optimistic: the rows change at once and go back if the server refuses.
        const update = async (
            status_id: string,
            change: { name?: string; position?: number },
            rows: readonly Pick<ReleaseStatusView, "status_id" | "name" | "sort_order">[],
        ) => {
            const transaction = createTransaction({
                mutationFn: async () => {
                    await collection.saveInOrder(project_id, () =>
                        api("PATCH", `${path}/${status_id}`, change, getToken),
                    )
                    await refetch()
                },
            })
            transaction.mutate(() => {
                for (const { status_id, name, sort_order } of rows)
                    collection.statuses.update(status_id, (draft) => {
                        draft.name = name
                        draft.sort_order = sort_order
                    })
            })
            await transaction.when("settled")
        }

        return {
            createStatus: async (category: AddableStage, name: string) =>
                collection.statuses.utils.writeUpsert(
                    await api<ReleaseStatusView>("POST", path, { category, name }, getToken),
                ),
            renameStatus: (status_id: string, name: string) => {
                const status = collection.statuses.get(status_id)
                return update(status_id, { name }, status ? [{ ...status, name }] : [])
            },
            moveStatus: (status_id: string, position: number) => {
                const moved = collection.statuses.get(status_id)
                if (!moved) return Promise.resolve()
                const rows = collection.statuses.toArray
                    .filter((status) => status.category === moved.category && status.status_id !== status_id)
                    .sort((a, b) => a.sort_order - b.sort_order)
                rows.splice(position, 0, moved)
                return update(
                    status_id,
                    { position },
                    rows.map((status, index) => ({ ...status, sort_order: index + 1 })),
                )
            },
            deleteStatus: async (status_id: string, move_to?: string) => {
                await api<void>("DELETE", `${path}/${status_id}`, { move_to }, getToken)
                await refetch()
            },
        }
    }, [collection, slug, project_id, getToken])

    return {
        statuses,
        isLoading: statuses.length === 0 && !error,
        error,
        retry: () => void collection.statuses.utils.refetch(),
        ...actions,
    }
}

export function withStatus<Release extends { status_id: string; stage: ReleaseStage }>(
    release: Release,
    statuses: readonly ReleaseStatusData[],
): (Release & { status: ReleaseStatusData }) | undefined {
    const status = statuses.find((candidate) => candidate.id === release.status_id)
    return status && { ...release, status }
}
