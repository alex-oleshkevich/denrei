import type { Mockup, Part, Parts } from "../../design/design-types"
import { optionsOf } from "../../design/editor/part-text"
import { childrenOf, idsIn, SCREEN_SLOT } from "../../design/editor/part-tree"
import { ownComponentOf, partsOfCopy } from "../../design/own-components"
import type { PlanIssue } from "../../plans-data"
import type { BoardItem } from "../board-data"
import { nameOfScreen } from "../flow-nodes"
import { type Box, inReadingOrder } from "../geometry"

/** An item or issue with the text, and the part of the screen that has it. */
export type Hit = { id: string; mockup_id?: string; part_id?: string }

export type Findable = {
    /** What is on each page, the first page first. */
    pages: readonly (readonly BoardItem[])[]
    issues: readonly PlanIssue[]
    mockups: readonly Mockup[]
    boxOf: (item: BoardItem) => Box
}

/** Every text that a part shows, also the ones inside a component of the project. */
function textsOf(part: Part, mockups: readonly Mockup[], trail: readonly string[] = []): string[] {
    const own = optionsOf(part, mockups).flatMap(({ name, option }) =>
        option.kind === "text" || option.kind === "list"
            ? [part.props[name] ?? option.fallback].flat().map(String)
            : [],
    )
    const component = ownComponentOf(part.type, mockups)
    if (!component || trail.includes(component.mockup_id)) return own
    const inside = Object.values(partsOfCopy(component, part.props))
    return [...own, ...inside.flatMap((child) => textsOf(child, mockups, [...trail, component.mockup_id]))]
}

const withChildren = (parts: Parts, part_id: string): string[] => [
    part_id,
    ...childrenOf(parts, part_id).flatMap((id) => withChildren(parts, id)),
]

/** Where a text is on the board, as a person reads it. Issues that nobody placed stand below the first page. */
export function findHits(query: string, { pages, issues, mockups, boxOf }: Findable): Hit[] {
    const needle = query.trim().toLowerCase()
    if (!needle) return []
    const has = (...texts: (string | undefined)[]) => texts.some((text) => text?.toLowerCase().includes(needle))
    const mockupOf = new Map(mockups.map((mockup) => [mockup.mockup_id, mockup]))
    const hitIssues = new Set(
        issues.filter(({ title, issue }) => has(title, issue?.key)).map(({ plan_item_id }) => plan_item_id),
    )

    const hitsOf = ({ plan_item_id: id, kind, body, mockup_id }: BoardItem): Hit[] => {
        if (kind === "issue") return hitIssues.has(id) ? [{ id }] : []
        const mockup = mockupOf.get(mockup_id ?? "")
        if (!mockup) return has(body.text, body.target?.title, body.target?.key) ? [{ id }] : []

        const parts = mockup.content.parts ?? {}
        const matching = new Set(Object.keys(parts).filter((id) => parts[id] && has(...textsOf(parts[id], mockups))))
        const inside =
            matching.size === 0
                ? []
                : idsIn(parts, SCREEN_SLOT)
                      .flatMap((part_id) => withChildren(parts, part_id))
                      .filter((part_id) => matching.has(part_id))
        return [
            ...(has(nameOfScreen(mockup)) ? [{ id }] : []),
            ...inside.map((part_id) => ({ id, mockup_id: mockup.mockup_id, part_id })),
        ]
    }

    const placed = new Set(pages.flat().map(({ plan_item_id }) => plan_item_id))
    return pages.flatMap((items, index) => {
        const found = items.map((item) => ({ item, hits: hitsOf(item) })).filter(({ hits }) => hits.length > 0)
        const unplaced = index === 0 ? [...hitIssues].filter((id) => !placed.has(id)) : []
        return [
            ...inReadingOrder(found, ({ item }) => boxOf(item)).flatMap(({ hits }) => hits),
            ...unplaced.map((id) => ({ id })),
        ]
    })
}
