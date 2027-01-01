import { type Dispatch, type FocusEvent, type SetStateAction, useEffect } from "react"
import { leavesRow } from "@/commands"

export type FocusedIdSetter = Dispatch<SetStateAction<string | undefined>>

/** Keeps the focused row only while it has the focus and is on screen, so ⌘K never acts on a row that is gone. */
export function useRowFocus(id: string, setFocusedId: FocusedIdSetter | undefined) {
    useEffect(() => () => setFocusedId?.((current) => (current === id ? undefined : current)), [id, setFocusedId])

    return {
        onFocus: () => setFocusedId?.(id),
        onBlur: (event: FocusEvent) => {
            if (leavesRow(event)) setFocusedId?.(undefined)
        },
    }
}
