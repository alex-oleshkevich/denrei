import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { withStartedFill } from "@/features/issues/issues-data"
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
    const query = useLiveQuery(
        statusCollections(`${slug}:${project_id}`, () => createStatusCollection(slug, project_id, getToken)),
    )
    const statuses = useMemo(() => releaseStatusData(query.data), [query.data])

    return { statuses, isLoading: query.isLoading }
}

export function withStatus<Release extends { status_id: string; stage: ReleaseStage }>(
    release: Release,
    statuses: readonly ReleaseStatusData[],
): Release & { status: ReleaseStatusData } {
    const status = statuses.find((candidate) => candidate.id === release.status_id) ?? {
        ...RELEASE_STAGE[release.stage],
        id: release.status_id,
        stage: release.stage,
        sort_order: 0,
    }
    return { ...release, status }
}
