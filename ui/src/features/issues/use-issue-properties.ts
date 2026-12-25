import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useCallback, useState, useSyncExternalStore } from "react"
import type { IssuePickerKind } from "@/commands"
import type { IssueChange } from "./issues-data"

export type PropertyPicker = IssuePickerKind

export function useIssueProperties() {
    const [open, setOpen] = useState<PropertyPicker | null>(null)
    const openChange = useCallback(
        (picker: PropertyPicker) => (next: boolean) =>
            setOpen((current) => (next ? picker : current === picker ? null : current)),
        [],
    )

    return { open, setOpen, openChange }
}

export type PickerStore<Kind extends string = PropertyPicker> = {
    subscribe(listener: () => void): () => void
    getOpen(): Kind | null
    setOpen(picker: Kind | null): void
}

function newPickerStore<Kind extends string>(): PickerStore<Kind> {
    let open: Kind | null = null
    const listeners = new Set<() => void>()

    return {
        subscribe(listener) {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        getOpen: () => open,
        setOpen(picker) {
            open = picker
            for (const listener of listeners) listener()
        },
    }
}

// The second signature keeps `useState(createPickerStore)` typed to the issue pickers.
export const createPickerStore: { <Kind extends string>(): PickerStore<Kind>; (): PickerStore } = newPickerStore

export function usePickerOpen<Kind extends string>(store: PickerStore<Kind>) {
    const open = useSyncExternalStore(store.subscribe, store.getOpen)
    const openChange = useCallback(
        (picker: Kind) => (next: boolean) =>
            store.setOpen(next ? picker : store.getOpen() === picker ? null : store.getOpen()),
        [store],
    )

    return { open, openChange }
}

/** The phone sheet around some pickers: it opens with them and stays open when they close. */
export function usePickerSheet<Kind extends string>(store: PickerStore<Kind>) {
    const { open } = usePickerOpen(store)
    const isMobile = useIsMobile()
    const [isOpen, setOpen] = useState(false)
    if (isMobile && open && !isOpen) setOpen(true)
    const change = (next: boolean) => {
        if (!next) store.setOpen(null)
        setOpen(next)
    }
    return [isOpen, change] as const
}

export type IssueChangeHandler = (change: IssueChange) => unknown
