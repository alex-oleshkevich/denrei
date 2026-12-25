import { useLiveQuery } from "@tanstack/react-db"
import { useMemo } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { queryErrorOf, withStartedFill } from "@/features/issues/issues-data"
import { collectionCache } from "@/lib/live"
import { createStatusList } from "@/lib/live/status-list"
import type { DeliveryCategory, DeliveryStatus } from "./DeliveryStatusIcon"

const STATUSES_MODEL = "delivery_statuses"

export type DeliveryStatusView = {
    delivery_status_id: string
    project_id: string
    app_id: string
    name: string
    category: DeliveryCategory
    sort_order: number
}

const CATEGORY_ORDER: readonly DeliveryCategory[] = ["pending", "active", "live", "failed"]

export function deliveryStatusData(views: readonly DeliveryStatusView[]): DeliveryStatus[] {
    const ordered = [...views].sort(
        (a, b) =>
            CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.sort_order - b.sort_order,
    )
    const fills = withStartedFill(
        ordered
            .filter((status) => status.category === "active")
            .map((status) => ({
                status_id: status.delivery_status_id,
                category: "started" as const,
                sort_order: status.sort_order,
            })),
    )
    const fillOf = new Map(fills.map(({ status_id, startedFill }) => [status_id, startedFill]))
    return ordered.map(({ delivery_status_id, name, category }) => ({
        delivery_status_id,
        name,
        category,
        startedFill: fillOf.get(delivery_status_id),
    }))
}

const statusLists = collectionCache((list: ReturnType<typeof createStatusList<DeliveryStatusView>>) => list.statuses)

export function useDeliveryStatuses(slug: string, project_id: string, app_id: string) {
    const { getToken } = useAuthAdapter()
    const { statuses: collection, ...actions } = statusLists(`${slug}:${app_id}`, () =>
        createStatusList<DeliveryStatusView>({
            slug,
            model: STATUSES_MODEL,
            scope: app_id,
            path: `/api/workspaces/${encodeURIComponent(slug)}/projects/${project_id}/apps/${app_id}/delivery-statuses`,
            getKey: (status) => status.delivery_status_id,
            accepts: (status) => status.app_id === app_id,
            getToken,
        }),
    )
    const query = useLiveQuery(collection)
    const statuses = useMemo(() => deliveryStatusData(query.data), [query.data])
    // An app always has statuses, so an empty list means not loaded.
    const error =
        statuses.length === 0
            ? queryErrorOf(slug, app_id, STATUSES_MODEL, query.isSyncError || query.isLoadingError)
            : undefined

    return {
        statuses,
        isLoading: statuses.length === 0 && !error,
        error,
        retry: () => void collection.utils.refetch(),
        ...actions,
    }
}
