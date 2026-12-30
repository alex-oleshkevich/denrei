import type { BoardItem } from "../board-data"

/** An arrow that leads to another screen. */
export type PlayLink = { arrow_id: string; to_id: string; text: string }

/** Where the arrows of a screen lead. One with two heads leads both ways, and a plain line nowhere. */
export function linksFrom(items: readonly BoardItem[], mockup_id: string): PlayLink[] {
    const screenOf = new Map(items.map((item) => [item.plan_item_id, item.kind === "screen" ? item.mockup_id : null]))
    return items.flatMap(({ kind, plan_item_id: arrow_id, from_id, to_id, body }) => {
        const [from, to] = [screenOf.get(from_id ?? ""), screenOf.get(to_id ?? "")]
        if (kind !== "arrow" || !from || !to || from === to || body.heads === "none") return []
        const text = body.text ?? ""
        if (from === mockup_id) return { arrow_id, to_id: to, text }
        return to === mockup_id && body.heads === "both" ? { arrow_id, to_id: from, text } : []
    })
}
