import { useState } from "react"

/** The earlier list while its items are the same, so what takes it is not drawn again. */
export function useSameItems<Item>(items: readonly Item[]): readonly Item[] {
    const [kept, setKept] = useState(items)
    const isSame = kept.length === items.length && kept.every((item, index) => item === items[index])
    if (!isSame) setKept(items)
    return isSame ? kept : items
}
