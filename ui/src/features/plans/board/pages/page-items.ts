import type { BoardChange, BoardItem } from "../board-data"
import { newItem, withContents } from "../board-edits"
import { type Box, boundsOf, freeSpot, roomOf } from "../geometry"

/** A plan without pages has one all the same. */
export const ONLY_PAGE = "first"
const NO_BOX = { x: 0, y: 0, w: 0, h: 0 }

export type BoardPage = { page_id: string; name: string; sort_order: number }

export function pagesOf(items: readonly BoardItem[]): readonly [BoardPage, ...BoardPage[]] {
    const [first, ...rest] = items
        .filter(({ kind }) => kind === "page")
        .map(({ plan_item_id: page_id, body, sort_order }) => ({
            page_id,
            name: body.text ?? "Page",
            sort_order: sort_order ?? 0,
        }))
        .sort((a, b) => a.sort_order - b.sort_order || (a.page_id < b.page_id ? -1 : 1))
    return first ? [first, ...rest] : [{ page_id: ONLY_PAGE, name: "Page 1", sort_order: 0 }]
}

/** An item without a page, or whose page is gone, is on the first one. */
export function pageIdOf(item: BoardItem | undefined, pages: readonly [BoardPage, ...BoardPage[]]): string {
    return pages.find(({ page_id }) => page_id === item?.page_id)?.page_id ?? pages[0].page_id
}

export const itemsOnPage = (
    items: readonly BoardItem[],
    pages: readonly [BoardPage, ...BoardPage[]],
    page_id: string,
): BoardItem[] => items.filter((item) => item.kind !== "page" && pageIdOf(item, pages) === page_id)

const pageItem = ({ page_id, name, sort_order }: BoardPage): BoardItem => ({
    ...newItem("page", { text: name }, NO_BOX, 0),
    plan_item_id: page_id,
    sort_order,
})

/** Saves the only page of a plan too, which had no row until now. */
export function savedPages(pages: readonly [BoardPage, ...BoardPage[]]): readonly [BoardPage, ...BoardPage[]] {
    const [first, ...rest] = pages
    return first.page_id === ONLY_PAGE ? [{ ...first, page_id: crypto.randomUUID() }] : [first, ...rest]
}

export function newPage(pages: readonly BoardPage[]): BoardPage {
    const names = new Set(pages.map(({ name }) => name))
    let number = pages.length + 1
    while (names.has(`Page ${number}`)) number++
    const sort_order = Math.max(...pages.map((page) => page.sort_order)) + 1
    return { page_id: crypto.randomUUID(), name: `Page ${number}`, sort_order }
}

export const savePages = (pages: readonly BoardPage[]): BoardChange => ({ upsert: pages.map(pageItem), remove: [] })

/** Changes places with a neighbor. What stood on the first page without saying so now says it. */
export function movePage(items: readonly BoardItem[], page_id: string, step: 1 | -1): BoardChange | undefined {
    const pages = pagesOf(items)
    const index = pages.findIndex((page) => page.page_id === page_id)
    const [page, other] = [pages[index], pages[index + step]]
    if (!page || !other) return undefined
    const [first] = pages
    const isFirstMoved = index === 0 || index + step === 0
    const unsaid = isFirstMoved
        ? itemsOnPage(items, pages, first.page_id).filter((item) => item.page_id !== first.page_id)
        : []
    const swapped = savePages([
        { ...page, sort_order: other.sort_order },
        { ...other, sort_order: page.sort_order },
    ])
    return { ...swapped, upsert: [...swapped.upsert, ...unsaid.map((item) => ({ ...item, page_id: first.page_id }))] }
}

type MoveInput = {
    /** What is on the page now, and what of it moves. */
    items: readonly BoardItem[]
    ids: ReadonlySet<string>
    page_id: string
    /** What the other page has already. */
    others: readonly Box[]
    boxOf: (item: BoardItem) => Box
}

/** Moves items with their frames' contents to a free place on another page. An arrow goes along with both its ends. */
export function moveToPage({ items, ids, page_id, others, boxOf }: MoveInput): BoardChange {
    const contents = withContents(items, ids).filter(({ kind }) => kind !== "arrow")
    const moved = new Set([...ids, ...contents.map(({ plan_item_id }) => plan_item_id)])
    const endsOf = ({ from_id, to_id }: BoardItem) => [from_id, to_id].filter((id) => id !== null)
    const goes = (item: BoardItem) =>
        endsOf(item).length > 0 ? endsOf(item).every((id) => moved.has(id)) : moved.has(item.plan_item_id)
    const going = items.filter(goes)

    const boxes = going.filter((item) => endsOf(item).length === 0).map((item) => roomOf(item.kind, boxOf(item)))
    const area = boxes.length > 0 ? boundsOf(boxes) : NO_BOX
    const spot = freeSpot(area, others, "right")
    return {
        upsert: going.map((item) => ({
            ...item,
            page_id,
            x: item.x + spot.x - area.x,
            y: item.y + spot.y - area.y,
            frame_id: item.frame_id && moved.has(item.frame_id) ? item.frame_id : null,
        })),
        remove: items
            .filter((item) => !goes(item) && endsOf(item).some((id) => moved.has(id)))
            .map(({ plan_item_id }) => plan_item_id),
    }
}
