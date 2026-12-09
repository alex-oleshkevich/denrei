export type PagesSearch = { trashed?: true }

export function parsePagesSearch(search: Record<string, unknown>): PagesSearch {
    return { trashed: search.trashed === true || search.trashed === 1 || search.trashed === "1" ? true : undefined }
}
