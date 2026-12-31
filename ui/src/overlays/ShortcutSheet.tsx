import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { HotkeyHint, type HotkeyHintProps } from "@/commands/HotkeyHint"
import { groupBySection } from "./group-by-section"

export type ShortcutSheetItem = {
    id: string
    title: string
    section: string
    hotkey: HotkeyHintProps["hotkey"]
    otherHotkey?: HotkeyHintProps["hotkey"]
}

const WIDGET_KEYS: readonly Omit<ShortcutSheetItem, "section">[] = [
    { id: "up", title: "Move up", hotkey: "ArrowUp" },
    { id: "down", title: "Move down", hotkey: "ArrowDown" },
    { id: "choose", title: "Choose", hotkey: "Enter" },
    { id: "number", title: "Choose a numbered option", hotkey: "1" },
    { id: "close", title: "Close", hotkey: "Escape" },
    { id: "toggle", title: "Toggle an option (in a picker)", hotkey: "Space" },
]

type ShortcutGroupProps = { section: string; items: readonly Omit<ShortcutSheetItem, "section">[] }

function ShortcutGroup({ section, items }: ShortcutGroupProps) {
    return (
        <section aria-label={section} className="flex flex-col gap-2">
            <h3 className="font-medium text-fg-tertiary text-meta">{section}</h3>
            {items.map((shortcut) => (
                <div key={shortcut.id} className="flex items-center justify-between gap-3 text-ui">
                    {shortcut.title}
                    <span className="flex items-center gap-1.5">
                        <HotkeyHint hotkey={shortcut.hotkey} />
                        {shortcut.otherHotkey && <HotkeyHint hotkey={shortcut.otherHotkey} />}
                    </span>
                </div>
            ))}
        </section>
    )
}

export type ShortcutSheetProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    shortcuts: readonly ShortcutSheetItem[]
}

export function ShortcutSheet({ open, onOpenChange, shortcuts }: ShortcutSheetProps) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent data-top-layer side="right">
                <SheetHeader>
                    <SheetTitle>Keyboard shortcuts</SheetTitle>
                    <SheetDescription>Single keys pause while you type in a field.</SheetDescription>
                </SheetHeader>
                <div
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll a list that holds no focusable entry
                    tabIndex={0}
                    className="flex flex-col gap-4 overflow-y-auto px-4 pb-4"
                >
                    {groupBySection(shortcuts).map(([section, items]) => (
                        <ShortcutGroup key={section} section={section} items={items} />
                    ))}
                    <ShortcutGroup section="In lists and pickers" items={WIDGET_KEYS} />
                </div>
            </SheetContent>
        </Sheet>
    )
}
