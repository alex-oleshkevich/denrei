import type { PlanPagesContext } from "@/commands/plan-board-commands"
import type { Board } from "../board"
import type { BoardChange } from "../board-data"
import { heldFrames, newItem } from "../board-edits"
import type { BoardScreens } from "../board-screens"
import { CARD_SIZE, roomOf } from "../geometry"
import { type BoardPage, movePage, moveToPage, newPage, savedPages, savePages } from "./page-items"

/** Stands for a page that is made for what moves there. */
export const NEW_PAGE = "new"

export type BoardPages = ReturnType<typeof createBoardPages>

/** What a person does with the pages of the board. Every change is one step for Undo. */
export function createBoardPages(board: Board, screens: BoardScreens) {
    const { ui, pages, page, openPage } = board
    const indexNow = () => pages().findIndex(({ page_id }) => page_id === page().page_id)
    const neighbor = (step: 1 | -1): BoardPage | undefined => pages()[indexNow() + step]

    const open = (page_id: string) => {
        openPage(page_id)
        board.focus()
    }
    /** The change comes first, so the page is there when it opens. */
    const editAndOpen = (change: BoardChange, page_id: string, options?: Parameters<Board["edit"]>[1]) => {
        void board.edit(change, options)
        open(page_id)
    }

    const add = () => {
        const saved = savedPages(pages())
        const added = newPage(saved)
        editAndOpen(savePages([...(pages().length === 1 ? saved : []), added]), added.page_id)
    }

    const remove = () => {
        const gone = page()
        const next = neighbor(-1) ?? neighbor(1)
        if (!next) return
        const items = board.items()
        const trashed = items.flatMap(({ plan_item_id, mockup_id }) =>
            screens.mockupOf(mockup_id)?.kind === "screen" ? [screens.trashStep(plan_item_id, mockup_id ?? "")] : [],
        )
        const ids = items.map(({ plan_item_id }) => plan_item_id)
        editAndOpen({ upsert: [], remove: [gone.page_id, ...ids] }, next.page_id, { plan: trashed })
    }

    const move = (step: 1 | -1) => () => {
        const change = movePage(board.allItems(), page().page_id, step)
        if (change) void board.edit(change)
    }

    const moveSelection = (target: string) => {
        const { selectedIds } = ui.get()
        const held = heldFrames(board.items())
        const free = new Set(selectedIds.filter((id) => !board.itemOf(id)?.body.is_locked && !held.has(id)))
        // An issue that stands in its column gets a place of its own.
        const unplaced = selectedIds.flatMap((id) => {
            const box = board.issueOf(id) && !board.itemOf(id) ? board.boxOf(id) : undefined
            return box ? [{ ...newItem("issue", {}, { x: box.x, y: box.y, ...CARD_SIZE }, 1), plan_item_id: id }] : []
        })
        const saved = savedPages(pages())
        const added = target === NEW_PAGE ? newPage(saved) : undefined
        const page_id = added?.page_id ?? target
        const change = moveToPage({
            items: [...board.items(), ...unplaced],
            ids: free,
            page_id,
            others: added ? [] : board.itemsOn(page_id).map((item) => roomOf(item.kind, item)),
            boxOf: board.boxOfItem,
        })
        const rows = added ? savePages([...(pages().length === 1 ? saved : []), added]).upsert : []
        editAndOpen({ ...change, upsert: [...rows, ...change.upsert] }, page_id, {
            select: change.upsert.map(({ plan_item_id }) => plan_item_id),
        })
        requestAnimationFrame(() =>
            requestAnimationFrame(() =>
                board.bringIntoView(change.upsert.flatMap((item) => board.boxOf(item.plan_item_id) ?? [])),
            ),
        )
    }

    return {
        open,
        moveSelection,
        rename: (name: string) => {
            const [saved] = pages().length === 1 ? savedPages(pages()) : [page()]
            return board.edit(savePages([{ ...saved, name }]))
        },
        context: (): PlanPagesContext => {
            const [previous, next] = [neighbor(-1), neighbor(1)]
            const hasMore = previous !== undefined || next !== undefined
            return {
                add,
                rename: () => ui.set({ dialog: { kind: "renamePage" } }),
                ...(hasMore && { go: () => ui.set({ pagePicker: "go" }), remove }),
                ...(previous && { openPrevious: () => open(previous.page_id), moveEarlier: move(-1) }),
                ...(next && { openNext: () => open(next.page_id), moveLater: move(1) }),
            }
        },
    }
}
