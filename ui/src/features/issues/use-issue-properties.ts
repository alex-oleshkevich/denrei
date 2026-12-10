import { type Hotkey, useHotkeys } from "@tanstack/react-hotkeys"
import { useCallback, useState } from "react"
import { isOverlayOpen } from "@/commands"
import type { IssueChange } from "./issues-data"

export type PropertyPicker =
    | "status"
    | "priority"
    | "type"
    | "assignee"
    | "delegate"
    | "reporter"
    | "labels"
    | "parent"
    | "epic"

const PICKER_HOTKEYS: [Hotkey, PropertyPicker][] = [
    ["S", "status"],
    ["P", "priority"],
    ["T", "type"],
    ["A", "assignee"],
    ["D", "delegate"],
    ["R", "reporter"],
    ["L", "labels"],
]

export function useIssueProperties(inOverlay?: boolean) {
    const [open, setOpen] = useState<PropertyPicker | null>(null)
    const openChange = useCallback((picker: PropertyPicker) => (next: boolean) => setOpen(next ? picker : null), [])

    useHotkeys(
        PICKER_HOTKEYS.map(([hotkey, picker]) => ({
            hotkey,
            callback: () => {
                if (inOverlay || !isOverlayOpen()) setOpen(picker)
            },
        })),
        { conflictBehavior: "allow" },
    )

    return { open, openChange }
}

export type IssueChangeHandler = (change: IssueChange) => unknown
