import { useCallback, useState, useSyncExternalStore } from "react"
import type { IssuePickerKind } from "@/commands"
import type { IssueChange } from "./issues-data"

export type PropertyPicker = IssuePickerKind

export function useIssueProperties() {
    const [open, setOpen] = useState<PropertyPicker | null>(null)
    const openChange = useCallback((picker: PropertyPicker) => (next: boolean) => setOpen(next ? picker : null), [])

    return { open, setOpen, openChange }
}

export function createPickerStore() {
    let open: PropertyPicker | null = null
    const listeners = new Set<() => void>()

    return {
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        getOpen: () => open,
        setOpen(picker: PropertyPicker | null) {
            open = picker
            for (const listener of listeners) listener()
        },
    }
}

export type PickerStore = ReturnType<typeof createPickerStore>

export function usePickerOpen(store: PickerStore) {
    const open = useSyncExternalStore(store.subscribe, store.getOpen)
    const openChange = useCallback(
        (picker: PropertyPicker) => (next: boolean) => store.setOpen(next ? picker : null),
        [store],
    )

    return { open, openChange }
}

export type IssueChangeHandler = (change: IssueChange) => unknown
