import type { Board } from "../board"
import type { BoardScreens } from "../board-screens"
import { type Box, boundsOf, boxBetween, CARD_SIZE, centerOf, FRAME_HEAD, SCREEN_HEAD } from "../geometry"
import { findHits, type Hit } from "./find-hits"

const NOWHERE: Box = { x: 0, y: 0, w: 0, h: 0 }

export type BoardFind = ReturnType<typeof createBoardFind>

/** Goes through the texts on the board that match what a person typed. */
export function createBoardFind(board: Board, screens: BoardScreens) {
    const { ui, root, editor, latest } = board
    let last: Hit | undefined

    /** An arrow is where its text is, in the middle. */
    const boxOf = (id: string): Box => {
        const item = board.itemOf(id)
        if (item?.kind !== "arrow") return boundsOf(screens.boxesOf(id))
        const { from, to } = board.lineOf(item)
        return { ...centerOf(boxBetween(from, to)), w: 0, h: 0 }
    }
    const hitsOf = (query: string, whereIs: (id: string) => Box) =>
        findHits(query, {
            pages: board.pages().map(({ page_id }) => board.itemsOn(page_id)),
            issues: board.plan().issues,
            mockups: latest.current.mockups,
            boxOf: ({ plan_item_id }) => whereIs(plan_item_id),
        })

    /** The part with the text, or the name of a screen or frame, which may itself be larger than the view. */
    const placeOf = ({ id, mockup_id, part_id }: Hit): Box => {
        const part = mockup_id && part_id && screens.boxOfPart({ mockup_id, part_id })
        if (part) return part
        const box = boxOf(id)
        const kind = board.itemOf(id)?.kind
        if (kind === "screen") return { x: box.x, y: box.y - SCREEN_HEAD, w: CARD_SIZE.w, h: SCREEN_HEAD }
        return kind === "frame" ? { ...box, w: CARD_SIZE.w, h: FRAME_HEAD } : box
    }

    const show = (hit: Hit) => {
        const { id, mockup_id, part_id } = hit
        if (mockup_id && part_id) editor.select({ mockup_id, part_id })
        else {
            board.selectExactly(id)
            editor.clearPart()
        }
        requestAnimationFrame(() => board.revealReadable(placeOf(hit), board.itemOf(id)?.body.size))
    }

    const go = (step: 1 | -1) => () => {
        const found = hitsOf(ui.get().find ?? "", boxOf)
        const at = found.findIndex(({ id, part_id }) => id === last?.id && part_id === last.part_id)
        const start = found.findIndex(({ id }) => board.pageIdOf(id) === board.page().page_id)
        const hit = at === -1 ? found.at(step === 1 ? Math.max(start, 0) : -1) : found.at((at + step) % found.length)
        if (!hit) return
        last = hit
        board.endTwin()
        screens.goTo(hit.id, () => show(hit))
    }

    return {
        open: () => {
            ui.set({ find: ui.get().find ?? "" })
            requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>("search input")?.select())
        },
        /** Runs while a person types, so it does not look up where the hits are. */
        has: (query: string) => hitsOf(query, () => NOWHERE).length > 0,
        next: go(1),
        previous: go(-1),
        close: () => {
            ui.set({ find: undefined })
            board.focus(ui.get().selectedIds[0])
        },
    }
}
