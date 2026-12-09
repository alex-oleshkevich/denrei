import { MEMORY_KINDS, type MemoryKind } from "./memories-data"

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
