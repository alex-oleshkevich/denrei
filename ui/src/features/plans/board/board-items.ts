import { DEVICE_SIZE, type Mockup } from "../design/design-types"
import {
    applyChange,
    type BoardChange,
    type BoardItem,
    type BoardReply,
    type BoardSave,
    invertChange,
    isEmptyChange,
    type PlanSaved,
    type SaveBoard,
} from "./board-data"
import { newItem } from "./board-edits"
import type { BoardUi } from "./board-ui"
import { type Box, boundsOf, freeSpot, roomOf, SCREEN_GAP, SCREEN_HEAD, type Size, snap } from "./geometry"
import { type BoardPage, itemsOnPage, pageIdOf, pagesOf } from "./pages/page-items"

const COMPONENT_HEIGHT = 96

export function sizeOfScreen({ kind, device }: Mockup): Size {
    const { width, height } = DEVICE_SIZE[device]
    return { w: width, h: kind === "component" ? COMPONENT_HEIGHT : height }
}

export const screenItem = (mockup: Mockup, { x, y }: { x: number; y: number }, z: number): BoardItem => ({
    ...newItem("screen", {}, { x, y, ...sizeOfScreen(mockup) }, z),
    mockup_id: mockup.mockup_id,
    look: mockup.look,
})

/** Screens that nobody placed stand on the first page beside the last one, or under everything when there is none. */
function placesOf(
    saved: readonly BoardItem[],
    firstPage: readonly BoardItem[],
    mockups: readonly Mockup[],
    before: readonly BoardItem[],
) {
    const placed = saved.filter(({ kind }) => kind === "screen")
    const waiting = mockups.filter(
        ({ kind, mockup_id }) => kind === "screen" && !placed.some((item) => item.mockup_id === mockup_id),
    )
    if (waiting.length === 0) return []

    const boxes: Box[] = firstPage.filter(({ kind }) => kind !== "arrow").map((item) => roomOf(item.kind, item))
    const last = firstPage.filter(({ kind }) => kind === "screen").sort((a, b) => b.x + b.w - a.x - a.w)[0]
    const area = boxes.length > 0 ? boundsOf(boxes) : undefined
    const start = last ?? { x: area?.x ?? 0, y: area ? snap(area.y + area.h) + SCREEN_GAP : 0 }

    return waiting.map((mockup) => {
        const room = roomOf("screen", { x: start.x, y: start.y, ...sizeOfScreen(mockup) })
        const spot = freeSpot(room, boxes, "right")
        boxes.push(spot)
        const item = {
            ...screenItem(mockup, { x: spot.x, y: spot.y + SCREEN_HEAD }, 1),
            plan_item_id: mockup.mockup_id,
        }
        // The same object while nothing changed, so an edit of one screen does not draw the others.
        return (
            before.find(
                ({ mockup_id, x, y, w }) =>
                    mockup_id === item.mockup_id && x === item.x && y === item.y && w === item.w,
            ) ?? item
        )
    })
}

/** An edit inside a screen changes no place. */
const haveSamePlaces = (before: readonly Mockup[], after: readonly Mockup[]) =>
    before.length === after.length &&
    before.every(({ mockup_id, kind, device }, i) => {
        const now = after[i]
        return mockup_id === now?.mockup_id && kind === now.kind && device === now.device
    })

const idsOf = (items: readonly BoardItem[]) => items.map(({ plan_item_id }) => plan_item_id)

export type BoardItems = ReturnType<typeof createBoardItems>

/** The saved items, the places of new screens, and the open components, which only this person sees. */
export function createBoardItems(saveBoard: SaveBoard, ui: BoardUi, mockups: () => readonly Mockup[]) {
    let places: BoardItem[] = []
    let last:
        | { saved: BoardItem[]; open: readonly BoardItem[]; mockups: readonly Mockup[]; items: BoardItem[] }
        | undefined

    const items = () => {
        const now = { saved: saveBoard.items(), open: ui.get().openItems, mockups: mockups() }
        if (last?.saved === now.saved && last.open === now.open && haveSamePlaces(last.mockups, now.mockups))
            return last.items
        const pages = pagesOf(now.saved)
        places = placesOf(now.saved, itemsOnPage(now.saved, pages, pages[0].page_id), now.mockups, places)
        last = { ...now, items: [...now.saved, ...places, ...now.open] }
        return last.items
    }

    let lastPage:
        | { all: BoardItem[]; page_id: string; pages: ReturnType<typeof pagesOf>; items: BoardItem[] }
        | undefined
    /** The open page, and what is on it. */
    const shown = () => {
        const all = items()
        const pages = lastPage?.all === all ? lastPage.pages : pagesOf(all)
        const page: BoardPage = pages.find(({ page_id }) => page_id === ui.get().pageId) ?? pages[0]
        if (lastPage?.all !== all || lastPage.page_id !== page.page_id)
            lastPage = { all, pages, page_id: page.page_id, items: itemsOnPage(all, pages, page.page_id) }
        return { page, pages, items: lastPage.items }
    }

    const isComponent = (id: string | null) =>
        mockups().some((mockup) => mockup.mockup_id === id && mockup.kind === "component")

    const save = async (change: BoardSave, planSaved: PlanSaved): Promise<BoardReply> => {
        const { openItems } = ui.get()
        // An open component has the id of its mockup, also for its arrows.
        const isOwn = ({ mockup_id, from_id, to_id }: BoardItem) => [mockup_id, from_id, to_id].some(isComponent)
        const kept = change.upsert.filter(isOwn)
        const shared = change.upsert.filter((item) => !isOwn(item))
        const own = { upsert: kept, remove: [...change.remove, ...idsOf(shared)] }
        const ownBack = invertChange(openItems, own)
        if (openItems.length + kept.length > 0) ui.set({ openItems: applyChange(openItems, own) })

        const savedIds = new Set(idsOf([...saveBoard.items(), ...places]))
        // The server knows nothing of the place that an unplaced screen had until now.
        const unsavedIds = new Set(idsOf(places))
        const saved = {
            ...change,
            upsert: shared,
            remove: [...change.remove, ...idsOf(kept)].filter((id) => savedIds.has(id)),
            was: change.was.filter((item) => !isOwn(item) && !unsavedIds.has(item.plan_item_id)),
        }
        if (!isEmptyChange(saved)) {
            // The place of a new screen is saved with the next change, so nothing makes it jump later.
            const touched = new Set([...idsOf(shared), ...saved.remove])
            saved.upsert = [...places.filter(({ plan_item_id }) => !touched.has(plan_item_id)), ...shared]
        }
        // Only what has a place can go.
        const unplaced = places.filter(({ plan_item_id }) => saved.remove.includes(plan_item_id))
        void saveBoard.save(
            { upsert: unplaced, remove: [], was: [], is_undo: false },
            Promise.resolve(new Set<string>()),
        )
        const reply = await saveBoard.save(saved, planSaved)
        if (typeof reply !== "object" && !isEmptyChange(ownBack))
            ui.set({ openItems: applyChange(ui.get().openItems, ownBack) })
        return reply
    }

    return {
        items,
        save,
        pages: () => shown().pages,
        page: () => shown().page,
        pageItems: () => shown().items,
        itemsOn: (page_id: string) => itemsOnPage(items(), shown().pages, page_id),
        pageIdOf: (id: string) =>
            pageIdOf(
                items().find(({ plan_item_id }) => plan_item_id === id),
                shown().pages,
            ),
        /** What is new belongs to the open page, unless it names another. */
        onOpenPage: (change: BoardChange): BoardChange => {
            const { page, pages } = shown()
            const page_id = items().some(({ plan_item_id }) => plan_item_id === pages[0].page_id) ? page.page_id : null
            const known = new Set(idsOf(items()))
            const isNew = ({ kind, plan_item_id, page_id }: BoardItem) =>
                kind !== "page" && page_id === null && !known.has(plan_item_id)
            return { ...change, upsert: change.upsert.map((item) => (isNew(item) ? { ...item, page_id } : item)) }
        },
    }
}
