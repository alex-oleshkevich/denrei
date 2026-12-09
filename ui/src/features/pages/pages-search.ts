import type { TabItem } from "@denrei/kit/components/app/responsive"

export const PAGE_TAB_ITEMS: readonly TabItem<"me" | "all">[] = [
    { value: "all", label: "All" },
    { value: "me", label: "Created by me" },
]

export type PagesSearch = { trashed?: true; author?: "me" }

export function parsePagesSearch(search: Record<string, unknown>): PagesSearch {
    return {
        trashed: search.trashed === true || search.trashed === 1 || search.trashed === "1" ? true : undefined,
        author: search.author === "me" ? "me" : undefined,
    }
}
