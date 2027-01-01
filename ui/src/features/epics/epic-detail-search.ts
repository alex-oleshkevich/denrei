export type EpicDetailSearch = { tab?: "activity" }

// The key stays when the value is unknown: without it the router keeps the unknown value.
export const parseEpicDetailSearch = (search: Record<string, unknown>): EpicDetailSearch => ({
    tab: search.tab === "activity" ? "activity" : undefined,
})
