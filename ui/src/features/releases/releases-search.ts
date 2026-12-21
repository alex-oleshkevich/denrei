import type { TabItem } from "@denrei/kit/components/app/responsive"

export type ReleasesView = "all" | "trashed"

export const RELEASE_TAB_ITEMS: readonly TabItem<ReleasesView>[] = [
    { value: "all", label: "All releases" },
    { value: "trashed", label: "Trashed" },
]

export type ReleasesSearch = { state?: "trashed" }

export function parseReleasesSearch(search: Record<string, unknown>): ReleasesSearch {
    return { state: search.state === "trashed" ? "trashed" : undefined }
}
