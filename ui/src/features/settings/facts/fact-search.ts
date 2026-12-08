import { FACT_KINDS, type FactKind } from "./facts-data"

export type FactSearch = {
    kind?: FactKind
    pinned?: true
    replaced?: true
}

export function parseFactSearch(search: Record<string, unknown>): FactSearch {
    return {
        kind: FACT_KINDS.find((kind) => kind === search.kind),
        pinned: search.pinned === true ? true : undefined,
        replaced: search.replaced === true ? true : undefined,
    }
}
