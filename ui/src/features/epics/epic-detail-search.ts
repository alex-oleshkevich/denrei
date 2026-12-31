export type EpicDetailSearch = { tab?: "activity" }

export const parseEpicDetailSearch = (search: Record<string, unknown>): EpicDetailSearch =>
    search.tab === "activity" ? { tab: "activity" } : {}
