import { toast } from "@denrei/kit/components/ui/toast"
import { createContext, type RefObject, use, useSyncExternalStore } from "react"
import { createStore } from "../../create-store"
import type { Mockup, PartEdit, PartPlace, Parts, PartValue } from "../design-types"
import type { MockupActions } from "../mockups/mockups-data"
import { usesComponent } from "../own-components"
import { applyEdits, invertEdits, partIdsInside } from "./apply-edits"
import type { RowSide } from "./layer-rows"
import type { Box, Point } from "./measure"
import {
    branchPiece,
    copyPiece,
    insertPiece,
    movePart,
    openSpot,
    type PartChange,
    type Piece,
    placedEdits,
    type Spot,
} from "./part-changes"

/** The text field in Layers, in the place of the id of a screen on the canvas. */
export const LAYERS_FRAME = "layers"

/** A screen, or one part of it. */
export type Selected = { mockup_id: string; part_id: string | null }

type LayerDrop = { row_id: string; at: RowSide }

type EditorState = {
    selected: Selected | null
    hovered: { mockup_id: string; part_id: string } | null
    /** The line on a screen that shows where a dragged part lands. */
    drop: { frame_id: string; line: Box } | null
    layerDrop: LayerDrop | null
    /** What a person drags, shown beside the pointer, and the row or button that it comes from. */
    drag: { label: string; source?: string; point: Point } | null
    /** The text that a person types on the canvas or in Layers. */
    text: { frame_id: string; part_id: string; option: string } | null
    copied: Piece | null
    /** The screen that waits for a person to choose the place of a comment. */
    placing_id: string | null
}

// Kept outside the pane, so a part can go to a screen of another plan.
let copied: Piece | null = null

/** The canvas that the screens lie on. It has the selection of whole screens, the focus and the history. */
export type EditorHost = {
    /** The screens of the plan and the components of its project, as they are now. */
    mockups: () => readonly Mockup[]
    actions: Pick<MockupActions, "edit" | "movePart" | "rename" | "setDevice">
    root: RefObject<HTMLElement | null>
    selectScreen: (mockup_id: string | null) => void
    /** Takes the focus after an action, so the keys go on working. */
    focus: () => void
    /** Does a change of a screen and keeps it for Undo. It resolves false when it did not go through, and so do both ways. */
    doStep: (mockup_id: string, step: { run: () => Promise<boolean>; back: () => Promise<boolean> }) => Promise<boolean>
}

/** What the pieces of the editor share. The object stays the same, so passing it on redraws nothing. */
export function createDesignEditor({ mockups, actions, root, selectScreen, focus, doStep }: EditorHost) {
    const { get, set, subscribe } = createStore<EditorState>({
        selected: null,
        hovered: null,
        drop: null,
        layerDrop: null,
        drag: null,
        text: null,
        copied,
        placing_id: null,
    })
    const select = (next: Selected | null) => {
        const { selected } = get()
        const isSame = selected?.mockup_id === next?.mockup_id && selected?.part_id === next?.part_id
        // Every edit selects its part again, and the same object keeps the bars and panels as they are.
        set({ selected: isSame ? selected : next, text: null })
        selectScreen(next?.mockup_id ?? null)
    }
    const mockupOf = (mockup_id: string) => mockups().find((mockup) => mockup.mockup_id === mockup_id)
    const edit = async (mockup_id: string, edits: readonly PartEdit[]) => Boolean(await actions.edit(mockup_id, edits))
    const partsOf = (mockup_id: string): Parts => mockupOf(mockup_id)?.content.parts ?? {}
    // Undo leaves a container that somebody filled, so redo does not add it again.
    const missing = (mockup_id: string, edits: readonly PartEdit[]) =>
        edits.filter((edit) => edit.op !== "add" || !partsOf(mockup_id)[edit.part_id])

    const change = (mockup_id: string, partChange: PartChange | undefined) => {
        if (!partChange || partChange.edits.length === 0) return
        const { edits, select: next_id } = partChange
        const parts = partsOf(mockup_id)
        const inverse = invertEdits(parts, edits)
        const before = get().selected

        doStep(mockup_id, {
            run: () => {
                select({ mockup_id, part_id: next_id })
                return edit(mockup_id, missing(mockup_id, edits))
            },
            back: () => {
                const isBack = before?.part_id && applyEdits(partsOf(mockup_id), inverse)[before.part_id]
                select({ mockup_id, part_id: isBack ? before.part_id : null })
                return edit(mockup_id, inverse)
            },
        })
    }

    const canHold = (mockup_id: string, { parts }: Piece) => {
        const isAllowed = mockupOf(mockup_id)?.kind !== "component" || !usesComponent(parts, mockup_id, mockups())
        if (!isAllowed) toast.add({ title: "A component cannot be inside itself.", type: "error" })
        return isAllowed
    }

    const insert = (mockup_id: string, piece: Piece, spot: Spot) => {
        if (canHold(mockup_id, piece)) change(mockup_id, insertPiece(partsOf(mockup_id), piece, spot))
    }

    /** The part goes with what is in it on the server, and `after` then tidies the screen that it left. */
    const carry = async (
        from: { mockup_id: string; part_id: string },
        to_id: string,
        place: PartPlace,
        before: readonly PartEdit[],
        after: readonly PartEdit[],
    ) => {
        const source = partsOf(from.mockup_id)
        const isTaken = partIdsInside(source, from.part_id).some((id) => partsOf(to_id)[id])
        const shown = (isTaken ? copyPiece : branchPiece)(source, from.part_id)
        select({ mockup_id: to_id, part_id: shown.root_id })
        const moved_id = await actions.movePart(
            { mockup_id: to_id, edits: before },
            { ...from, place, edits: after },
            {
                to: [...before, ...placedEdits(shown, place)],
                from: [{ op: "remove", part_id: from.part_id }, ...after],
            },
        )
        if (moved_id && get().selected?.part_id === shown.root_id) select({ mockup_id: to_id, part_id: moved_id })
        return moved_id
    }

    /** To another screen it is one step, so Undo there brings the part back to where it was. */
    const move = (from: { mockup_id: string; part_id: string }, to_id: string, spot: Spot) => {
        const parts = partsOf(from.mockup_id)
        if (from.mockup_id === to_id) return change(to_id, movePart(parts, from.part_id, spot))

        const part = parts[from.part_id]
        if (!part || !canHold(to_id, branchPiece(parts, from.part_id))) return
        const { edits, place } = openSpot(partsOf(to_id), spot)
        const unwrap = invertEdits(partsOf(to_id), edits)
        // The server gives a part another id when the screen has one like it.
        let [here_id, there_id] = [from.part_id, from.part_id]
        doStep(to_id, {
            run: async () => {
                const source = { mockup_id: from.mockup_id, part_id: here_id }
                const moved_id = await carry(source, to_id, place, missing(to_id, edits), [])
                there_id = moved_id ?? there_id
                return moved_id !== undefined
            },
            back: async () => {
                const there = { mockup_id: to_id, part_id: there_id }
                const moved_id = await carry(there, from.mockup_id, part.place, [], unwrap)
                here_id = moved_id ?? here_id
                return moved_id !== undefined
            },
        })
    }

    /** A change of the screen itself, such as its name. */
    const changeScreen = <Value>(
        mockup_id: string,
        [before, after]: readonly [Value, Value],
        save: (value: Value) => Promise<unknown>,
    ) => {
        if (before === after) return Promise.resolve(true)
        return doStep(mockup_id, {
            run: async () => Boolean(await save(after)),
            back: async () => Boolean(await save(before)),
        })
    }

    return {
        root,
        focus,
        mockups,
        getState: get,
        subscribe,
        set,
        select,
        /** Keeps up with the canvas: one screen is selected there, or something else. */
        follow: (mockup_id: string | undefined) => {
            if (get().selected?.mockup_id !== mockup_id)
                set({ selected: mockup_id ? { mockup_id, part_id: null } : null, text: null })
        },
        clearPart: () => {
            const { selected } = get()
            if (selected?.part_id) set({ selected: { ...selected, part_id: null }, text: null })
        },
        mockupOf,
        partsOf,
        change,
        insert,
        move,
        paste: (mockup_id: string, spot: Spot) => {
            const { copied: piece } = get()
            if (piece) insert(mockup_id, copyPiece(piece.parts, piece.root_id), spot)
        },
        copy: (mockup_id: string, part_id: string) => {
            copied = copyPiece(partsOf(mockup_id), part_id)
            set({ copied })
        },
        /** Something else was copied after the part. */
        dropCopied: () => {
            copied = null
            set({ copied })
        },
        setProps: (mockup_id: string, part_id: string, props: Record<string, PartValue | null>) =>
            change(mockup_id, { edits: [{ op: "set", part_id, props }], select: part_id }),
        setOpens: (mockup_id: string, part_id: string, opens_id: string | null) =>
            change(mockup_id, { edits: [{ op: "link", part_id, opens_id }], select: part_id }),
        rename: ({ mockup_id, name }: Mockup, next: string) =>
            changeScreen(mockup_id, [name, next], (value) => actions.rename(mockup_id, value)),
        setDevice: ({ mockup_id, device }: Mockup, next: Mockup["device"]) =>
            changeScreen(mockup_id, [device, next], (value) => actions.setDevice(mockup_id, value)),
    }
}

export type DesignEditorStore = ReturnType<typeof createDesignEditor>

export const EditorContext = createContext<DesignEditorStore | null>(null)

export function useEditor(): DesignEditorStore {
    const editor = use(EditorContext)
    if (!editor) throw new Error("useEditor needs an EditorContext")
    return editor
}

/** `select` gives the same value while nothing in it changed. */
export function useEditorState<Value>(select: (state: EditorState) => Value): Value {
    const editor = useEditor()
    return useSyncExternalStore(editor.subscribe, () => select(editor.getState()))
}
