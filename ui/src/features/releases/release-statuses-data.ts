import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { queryErrorOf, withStartedFill } from "@/features/issues/issues-data"
import { collectionCache } from "@/lib/live"
import { createStatusList } from "@/lib/live/status-list"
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

const statusLists = collectionCache((list: ReturnType<typeof createStatusList<ReleaseStatusView>>) => list.statuses)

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
    const { statuses: collection, ...actions } = statusLists(`${slug}:${project_id}`, () =>
        createStatusList<ReleaseStatusView>({
            slug,
            model: STATUSES_MODEL,
            scope: project_id,
            path: statusesPath(slug, project_id),
            getKey: (status) => status.status_id,
            accepts: (status) => status.project_id === project_id,
            getToken,
        }),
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
        // A failed first load keeps the collection in error until reload(), so refetch() is not enough.
        retry: () =>
            void (query.isLoadingError ? collection.reload() : collection.utils.refetch()).catch(() => undefined),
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
