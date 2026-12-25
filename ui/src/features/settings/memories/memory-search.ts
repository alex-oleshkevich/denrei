export const MEMORY_KINDS = ["decision", "constraint", "user", "metric", "risk", "question"] as const

export type MemoryKind = (typeof MEMORY_KINDS)[number]

export type MemorySearch = {
    kind?: MemoryKind
    pinned?: true
    replaced?: true
}

export function parseMemorySearch(search: Record<string, unknown>): MemorySearch {
    return {
        kind: MEMORY_KINDS.find((kind) => kind === search.kind),
        pinned: search.pinned === true ? true : undefined,
        replaced: search.replaced === true ? true : undefined,
    }
}
