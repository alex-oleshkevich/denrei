import type { TabItem } from "@denrei/kit/components/app/responsive"

export type PagesView = "all" | "me" | "trashed"

export const PAGE_TAB_ITEMS: readonly TabItem<PagesView>[] = [
    { value: "all", label: "All" },
    { value: "me", label: "Created by me" },
    { value: "trashed", label: "Trashed" },
]

export type PagesSearch = { trashed?: true; author?: "me" }

export function parsePagesSearch(search: Record<string, unknown>): PagesSearch {
    return {
        trashed: search.trashed === true || search.trashed === 1 || search.trashed === "1" ? true : undefined,
        author: search.author === "me" ? "me" : undefined,
    }
}

export const pagesViewOf = (search: PagesSearch): PagesView => (search.trashed ? "trashed" : (search.author ?? "all"))

export const searchOfPagesView = (view: PagesView): PagesSearch => ({
    trashed: view === "trashed" || undefined,
    author: view === "me" ? "me" : undefined,
})
