import type { TabItem } from "@denrei/kit/components/app/responsive"
import { byStatusOrder, isOpenRelease, releaseLabel } from "./release-parts"
import type { ReleaseView } from "./releases-data"

export type ReleasesView = "active" | "released" | "canceled" | "trashed" | "all"
export type ReleaseOrder = "date" | "name" | "status" | "progress"

export const RELEASE_TAB_ITEMS: readonly TabItem<ReleasesView>[] = [
    { value: "active", label: "Active" },
    { value: "released", label: "Released" },
    { value: "canceled", label: "Canceled" },
    { value: "trashed", label: "Trashed" },
    { value: "all", label: "All releases" },
]

export const RELEASE_ORDER_ITEMS: readonly TabItem<ReleaseOrder>[] = [
    { value: "date", label: "Date" },
    { value: "name", label: "Name" },
    { value: "status", label: "Status" },
    { value: "progress", label: "Progress" },
]

export type ReleasesSearch = {
    state?: Exclude<ReleasesView, "active">
    app?: string
    orderBy?: Exclude<ReleaseOrder, "date">
}

export function parseReleasesSearch(search: Record<string, unknown>): ReleasesSearch {
    const { state, app, orderBy } = search
    return {
        state:
            state === "released" || state === "canceled" || state === "trashed" || state === "all" ? state : undefined,
        app: typeof app === "string" && app ? app : undefined,
        orderBy: orderBy === "name" || orderBy === "status" || orderBy === "progress" ? orderBy : undefined,
    }
}

export const releaseDay = ({ stage, released_on, target_date }: ReleaseView) =>
    stage === "released" ? released_on : target_date

const versionOrder = new Intl.Collator("en-US", { numeric: true })
const byVersion = (a: ReleaseView, b: ReleaseView) => versionOrder.compare(releaseLabel(a), releaseLabel(b))
const completion = ({ counted_issues, completed_issues }: ReleaseView) =>
    counted_issues > 0 ? completed_issues / counted_issues : 0

export function visibleReleases<Release extends ReleaseView>(
    releases: readonly Release[],
    search: ReleasesSearch,
    needle: string,
) {
    const { state = "active", app, orderBy } = search
    const matchesTab = (release: ReleaseView) => {
        if (state === "trashed") return release.deleted_at !== null
        if (release.deleted_at !== null) return false
        return state === "all" || (state === "active" ? isOpenRelease(release) : release.stage === state)
    }

    return releases
        .filter(
            (release) =>
                matchesTab(release) &&
                (!app || release.apps.some(({ app_id }) => app_id === app)) &&
                releaseLabel(release).toLowerCase().includes(needle),
        )
        .sort((a, b) => {
            if (state === "trashed") return (b.deleted_at ?? "").localeCompare(a.deleted_at ?? "") || byVersion(a, b)
            if (orderBy === "name") return byVersion(a, b)
            if (orderBy === "status") return byStatusOrder(a, b) || byVersion(a, b)
            if (orderBy === "progress") return completion(b) - completion(a) || byVersion(a, b)
            const dayA = releaseDay(a)
            const dayB = releaseDay(b)
            if (!dayA || !dayB) return Number(!dayA) - Number(!dayB) || byVersion(a, b)
            const result = state === "active" ? dayA.localeCompare(dayB) : dayB.localeCompare(dayA)
            return result || byVersion(a, b)
        })
}
