import { toast } from "@denrei/kit/components/ui/toast"
import { hashKey } from "@tanstack/react-query"
import type { ScreenPanel } from "@/commands/plan-design-commands"
import { apiErrorMessage } from "@/lib/api"
import type { Mockup } from "../design/design-types"
import type { Selected } from "../design/editor/editor-state"
import { frameOf, partBox } from "../design/editor/measure"
import type { MockupActions } from "../design/mockups/mockups-data"
import type { Board } from "./board"
import { type BoardChange, type BoardItem, NO_CHANGE, type Point } from "./board-data"
import { topOf } from "./board-edits"
import { makeStep, type PlanStep } from "./board-history"
import { screenItem, sizeOfScreen } from "./board-items"
import { type Box, freeSpot, inReadingOrder, roomOf, SCREEN_GAP, SCREEN_HEAD, snap } from "./geometry"

/** What takes the focus in each panel. */
const PANEL_FOCUS: Record<ScreenPanel, string> = {
    components: "input",
    layers: "[role=tree]",
    options: ":is(button, input, textarea)",
}

/** What Undo would lose with a screen. The order of the parts in the object says nothing. */
const lookOf = ({ name, device, content }: Mockup) => hashKey([name, device, content])

export type BoardScreens = ReturnType<typeof createBoardScreens>

/** What the board does with the screens on it, and with the components that a person opened. */
export function createBoardScreens(board: Board, actions: MockupActions) {
    const { ui, items, latest, editor } = board
    const mockupOf = (mockup_id: string | null) =>
        latest.current.mockups.find((mockup) => mockup.mockup_id === mockup_id)
    const itemOfMockup = (mockup_id: string | null) =>
        board.allItems().find((item) => item.kind === "screen" && item.mockup_id === mockup_id)
    const isOpen = (id: string) => ui.get().openItems.some(({ plan_item_id }) => plan_item_id === id)

    /** The first free place to the right of an item, or near a point. */
    const placeFor = (mockup: Mockup, beside: BoardItem | undefined, at: Point = board.viewCenter()): Point => {
        const size = sizeOfScreen(mockup)
        const box = beside && board.boxOfItem(beside)
        const spot = box
            ? { x: snap(box.x + box.w) + SCREEN_GAP, y: box.y }
            : { x: snap(at.x - size.w / 2), y: snap(at.y - size.h / 2) }
        const { x, y } = freeSpot(roomOf("screen", { ...spot, ...size }), board.boxes(), box ? "right" : "bottom")
        return { x, y: y + SCREEN_HEAD }
    }

    // A step can run after its board has closed, so it never reads what a board has drawn.
    const { plan_id } = board.plan()
    const mockupNow = (mockup_id: string) => actions.shownIn(plan_id).find((mockup) => mockup.mockup_id === mockup_id)
    // Someone may have deleted it, or brought it back, from its own page.
    const trash = async (mockup_id: string) => !mockupNow(mockup_id) || actions.trash(mockup_id)
    const restore = async (mockup_id: string) => mockupNow(mockup_id) !== undefined || actions.restore(mockup_id)
    const isChangedSince = (before: Mockup | undefined) => {
        if (!before) return false
        const now = mockupNow(before.mockup_id)
        return now !== undefined && lookOf(now) !== lookOf(before)
    }

    /** The server has just made it, so only Undo and Redo have something to do. */
    const madeStep = (id: string, mockup: Mockup) =>
        makeStep(
            id,
            async () => true,
            () => restore(mockup.mockup_id),
            () => trash(mockup.mockup_id),
            (direction) => direction === "back" && isChangedSince(mockup),
        )

    const makeAgain = ({ name, device, content, project }: Mockup) =>
        actions
            .create({ plan_id: board.plan().plan_id, project_id: project?.project_id ?? null, name, device, content })
            .catch((failure) => void toast.add({ title: apiErrorMessage(failure), type: "error" }))

    const show = (id: string) => {
        board.focus(id)
        requestAnimationFrame(() => board.reveal(id))
    }

    const openComponent = (component: Mockup) => {
        const { mockup_id: id } = component
        board.endTwin()
        if (!isOpen(id)) {
            const beside = itemOfMockup(editor.getState().selected?.mockup_id ?? null)
            const item = screenItem(component, placeFor(component, beside), topOf(items()))
            ui.set({ openItems: [...ui.get().openItems, { ...item, plan_item_id: id, page_id: board.page().page_id }] })
        }
        // It is on the board after the next draw.
        requestAnimationFrame(() =>
            goTo(id, () => {
                board.selectExactly(id)
                show(id)
            }),
        )
    }

    /** The arrows to them go too. */
    const closeComponents = (ids: readonly (string | null)[]) =>
        ui.set({
            openItems: ui
                .get()
                .openItems.filter(
                    (item) => ![item.plan_item_id, item.from_id, item.to_id].some((id) => id && ids.includes(id)),
                ),
        })

    const boxesOf = (id: string): Box[] => {
        const box = board.boxOf(id)
        const item = board.itemOf(id)
        if (!item) return box ? [box] : []
        const ends = [item.from_id, item.to_id].flatMap((end) => (end ? boxesOf(end) : []))
        return ends.length > 0 ? ends : [{ ...(box ?? item), x: item.x, y: item.y }]
    }

    const boxOfPart = ({ mockup_id, part_id }: Selected): Box | undefined => {
        const item = itemOfMockup(mockup_id)
        const frame = frameOf(board.root.current, mockup_id)
        const part = item && frame && part_id ? partBox(frame, part_id) : undefined
        return item && part && { x: item.x + part.x, y: item.y + part.y, w: part.width, h: part.height }
    }

    const setPanelOpen = (isPanelOpen: boolean) => {
        ui.set({ isPanelOpen })
        const { isPanelWanted, togglePanelWanted } = latest.current.view
        if (isPanelWanted !== isPanelOpen) togglePanelWanted()
    }

    /** The screens as a person reads the board, the ones on the open page first. The first one starts the flow. */
    const inOrder = () => {
        const { page_id: open_id } = board.page()
        const others = board.pages().filter(({ page_id }) => page_id !== open_id)
        return [items(), ...others.map(({ page_id }) => board.itemsOn(page_id))]
            .flatMap((onPage) => inReadingOrder(onPage, board.boxOfItem))
            .flatMap((item) => {
                const mockup = item.kind === "screen" && mockupOf(item.mockup_id)
                return mockup && mockup.kind === "screen" ? [mockup] : []
            })
    }

    /** Goes to the page of an item, and to the item once it is drawn. */
    const goTo = (id: string, then: () => void) => {
        const page_id = board.pageIdOf(id)
        if (page_id === board.page().page_id) return then()
        board.openPage(page_id)
        requestAnimationFrame(() => requestAnimationFrame(then))
    }

    return {
        inOrder,
        play: () => {
            const order = inOrder()
            const selected = order.find(({ mockup_id }) => mockup_id === editor.getState().selected?.mockup_id)
            board.endTwin()
            ui.set({ playId: (selected ?? order[0])?.mockup_id })
        },
        endPlay: (mockup_id: string) => {
            ui.set({ playId: undefined })
            const id = itemOfMockup(mockup_id)?.plan_item_id
            if (!id) return board.focus()
            goTo(id, () => {
                board.selectExactly(id)
                editor.clearPart()
                show(id)
            })
        },
        /** A press with Shift, or on one of many that are selected, is about the whole screen. */
        canPick: (mockup_id: string, { type, shiftKey }: { type: string; shiftKey: boolean }) => {
            const { isSelectingMore, selectedIds } = ui.get()
            const isOneOfMany =
                selectedIds.length > 1 && selectedIds.includes(itemOfMockup(mockup_id)?.plan_item_id ?? "")
            return type === "contextmenu" ? !isOneOfMany : !shiftKey && !isSelectingMore
        },
        /** After a click on a part, which is when a person wants to see its options. */
        showOptions: () => {
            const { isPanelOpen, screenPanel } = ui.get()
            const isWanted = latest.current.view.isPanelWanted && !board.isNarrow()
            ui.set({
                isPanelOpen: isPanelOpen || isWanted,
                screenPanel: isPanelOpen && screenPanel === "layers" ? "layers" : "options",
            })
        },
        toggleTheme: () => {
            const { resolvedTheme } = latest.current
            ui.set({ theme: (ui.get().theme ?? resolvedTheme) === "dark" ? "light" : "dark" })
        },
        goTo,
        setPanelOpen,
        boxesOf,
        boxOfPart,
        showPanel: (screenPanel: ScreenPanel, target = PANEL_FOCUS[screenPanel]) => {
            ui.set({ screenPanel })
            setPanelOpen(true)
            // The panel is on the page after the next draw.
            requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-screen-panel] ${target}`)?.focus())
        },
        show,
        mockupOf,
        itemOfMockup,
        openComponent,
        trashStep: (id: string, mockup_id: string): PlanStep => {
            const before = mockupNow(mockup_id)
            return {
                id,
                run: () => trash(mockup_id),
                back: () => restore(mockup_id),
                isKept: (direction) => direction === "forward" && isChangedSince(before),
            }
        },
        /** Puts a new screen beside the one it is a variant of, or where a person asked for it. */
        place: (mockup: Mockup, at?: Point) => {
            if (mockup.kind === "component") return openComponent(mockup)
            board.endTwin()
            const item = screenItem(mockup, placeFor(mockup, itemOfMockup(mockup.variant_of_id), at), topOf(items()))
            void board.add([item], { plan: [madeStep(item.plan_item_id, mockup)] })
            requestAnimationFrame(() => show(item.plan_item_id))
        },
        /**
         * Gives copied places their own screens. `kept` are the screens as they were when they were copied: one
         * that is deleted since is made again. A screen that cannot be made takes its arrows along.
         */
        withOwnScreens: async (copies: readonly BoardItem[], kept: readonly Mockup[] = []) => {
            const made = new Map<string, Mockup | undefined>()
            for (const { plan_item_id, mockup_id } of copies) {
                if (!mockup_id) continue
                const mockup = mockupOf(mockup_id)
                const gone = kept.find((other) => other.mockup_id === mockup_id)
                const copy = mockup ? actions.duplicate(mockup) : gone && makeAgain(gone)
                made.set(plan_item_id, (await copy) ?? undefined)
            }
            const isGone = (id: string | null) => id !== null && made.has(id) && !made.get(id)
            return {
                upsert: copies
                    .filter(({ plan_item_id, from_id, to_id }) => ![plan_item_id, from_id, to_id].some(isGone))
                    .map((item) => ({ ...item, mockup_id: made.get(item.plan_item_id)?.mockup_id ?? null })),
                plan: [...made].flatMap(([id, mockup]) => (mockup ? [madeStep(id, mockup)] : [])),
            }
        },
        closeComponent: (id: string) => {
            closeComponents([id])
            board.focus()
        },
        /** Lets go of the part and the components that are gone. */
        leaveGone: () => {
            const { selected } = editor.getState()
            const mockup = selected && mockupOf(selected.mockup_id)
            if (!mockup) editor.follow(undefined)
            else if (selected.part_id && !mockup.content.parts?.[selected.part_id]) editor.clearPart()
            const gone = ui.get().openItems.filter(({ mockup_id }) => mockup_id && !mockupOf(mockup_id))
            if (gone.length > 0) closeComponents(gone.map(({ plan_item_id }) => plan_item_id))
        },
        toggleTwin: () => {
            if (ui.get().twinId) return board.endTwin()
            const selected = editor.getState().selected?.mockup_id
            const screens = items().filter(({ mockup_id }) => mockupOf(mockup_id)?.kind === "screen")
            const item = screens.find(({ mockup_id }) => mockup_id === selected) ?? screens[0]
            if (!item?.mockup_id) return
            board.selectExactly(item.plan_item_id)
            board.fitNext([item.plan_item_id])
            board.showTwin(item.mockup_id)
        },
        /** What Undo changes comes into view, on a board that shows it. */
        bringBack: (ids: readonly string[], { upsert }: BoardChange = NO_CHANGE) => {
            const known = ids.map(board.itemOf).filter((item) => item && item.kind !== "page")
            const pageIds = [...upsert.filter(({ kind }) => kind !== "page"), ...known].map(
                (item) => item?.page_id ?? board.pages()[0].page_id,
            )
            if (pageIds.length > 0 && !pageIds.includes(board.page().page_id)) board.openPage(pageIds[0])
            const { twinId } = ui.get()
            if (twinId && !ids.includes(itemOfMockup(twinId)?.plan_item_id ?? "")) board.endTwin()
            for (const id of ids) {
                const mockup = mockupOf(id)
                if (mockup?.kind === "component" && !isOpen(id)) openComponent(mockup)
            }
            const before = ids.flatMap(boxesOf)
            const { selected: old } = editor.getState()
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    const { selected } = editor.getState()
                    // A part that went to another screen comes back where it was, which is not the screen in `ids`.
                    const screen_id = selected ? itemOfMockup(selected.mockup_id)?.plan_item_id : undefined
                    const isPart = screen_id !== undefined && (selected !== old || ids.includes(screen_id))
                    const part = isPart && selected ? boxOfPart(selected) : undefined
                    const after = part ? [part] : (isPart ? [screen_id] : ids).flatMap(boxesOf)
                    board.bringIntoView(after.length > 0 ? after : before)
                    // What had the focus may be gone.
                    if (document.activeElement === document.body) board.focus()
                }),
            )
        },
        zoomToSelection: () => {
            const { selected } = editor.getState()
            const part = selected && boxOfPart(selected)
            if (part) board.fitBox(part)
            else board.fit(ui.get().selectedIds)
        },
    }
}
