import type { TabItem } from "@denrei/kit/components/app/responsive"

export type LabelsView = "all" | "trashed"

export const LABEL_TAB_ITEMS: readonly TabItem<LabelsView>[] = [
    { value: "all", label: "All labels" },
    { value: "trashed", label: "Trashed" },
]

export type LabelsSearch = { trashed?: true }

export function parseLabelsSearch(search: Record<string, unknown>): LabelsSearch {
    return { trashed: search.trashed === true || search.trashed === 1 || search.trashed === "1" ? true : undefined }
}
