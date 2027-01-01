import { type Dispatch, type FocusEvent, type SetStateAction, useEffect } from "react"
import { OVERLAY_SELECTOR } from "@/commands"

export type FocusedIdSetter = Dispatch<SetStateAction<string | undefined>>

/** Keeps the focused row only while it has the focus and is on screen, so ⌘K never acts on a row that is gone. */
export function useRowFocus(id: string, setFocusedId: FocusedIdSetter | undefined) {
    useEffect(() => () => setFocusedId?.((current) => (current === id ? undefined : current)), [id, setFocusedId])

    return {
        onFocus: () => setFocusedId?.(id),
        onBlur: (event: FocusEvent) => {
            // Focus that moves into a menu, dialog or ⌘K still acts on this row.
            const next = event.relatedTarget
            if (!event.currentTarget.contains(next) && !next?.closest(OVERLAY_SELECTOR)) setFocusedId?.(undefined)
        },
    }
}
