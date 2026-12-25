import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { queryErrorOf, withStartedFill } from "@/features/issues/issues-data"
import { api, type TokenGetter } from "@/lib/api"
import { collectionCache, createWorkspaceCollection } from "@/lib/live"
import { RELEASE_STAGE, type ReleaseStage, type ReleaseStatusData } from "./release-parts"

const STATUSES_MODEL = "release_statuses"

export type ReleaseStatusView = {
    status_id: string
    project_id: string
    name: string
    category: ReleaseStage
    sort_order: number
}

const CATEGORY_ORDER: readonly ReleaseStage[] = ["planning", "stabilizing", "released", "canceled"]

function createStatusCollection(slug: string, project_id: string, getToken: TokenGetter) {
    const path = `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/release-statuses`
    return createWorkspaceCollection<ReleaseStatusView>({
        slug,
        model: STATUSES_MODEL,
        scope: project_id,
        queryFn: () => api<ReleaseStatusView[]>("GET", path, undefined, getToken),
        getKey: (status) => status.status_id,
        accepts: (status) => status.project_id === project_id,
    })
}

const statusCollections = collectionCache((collection: ReturnType<typeof createStatusCollection>) => collection)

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
    const query = useLiveQuery(collection)
    const statuses = useMemo(() => releaseStatusData(query.data), [query.data])
    // A project always has statuses, so an empty list means not loaded.
    const error =
        statuses.length === 0
            ? queryErrorOf(slug, project_id, STATUSES_MODEL, query.isSyncError || query.isLoadingError)
            : undefined

    return {
        statuses,
        isLoading: statuses.length === 0 && !error,
        error,
        retry: () => void collection.utils.refetch(),
    }
}

export function withStatus<Release extends { status_id: string; stage: ReleaseStage }>(
    release: Release,
    statuses: readonly ReleaseStatusData[],
): (Release & { status: ReleaseStatusData }) | undefined {
    const status = statuses.find((candidate) => candidate.id === release.status_id)
    return status && { ...release, status }
}
