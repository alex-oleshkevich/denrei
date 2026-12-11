import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@denrei/kit/components/ui/sheet"
import { HotkeyHint, type HotkeyHintProps } from "@/commands/HotkeyHint"
import { groupBySection } from "./group-by-section"

export type ShortcutSheetItem = { id: string; title: string; section: string; hotkey: HotkeyHintProps["hotkey"] }

export type ShortcutSheetProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    shortcuts: readonly ShortcutSheetItem[]
}

export function ShortcutSheet({ open, onOpenChange, shortcuts }: ShortcutSheetProps) {
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right">
                <SheetHeader>
                    <SheetTitle>Keyboard shortcuts</SheetTitle>
                    <SheetDescription>Single keys pause while you type in a field.</SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
                    {groupBySection(shortcuts).map(([section, items]) => (
                        <section key={section} aria-label={section} className="flex flex-col gap-2">
                            <h3 className="font-medium text-fg-tertiary text-meta">{section}</h3>
                            {items.map((shortcut) => (
                                <div key={shortcut.id} className="flex items-center justify-between gap-3 text-ui">
                                    {shortcut.title}
                                    <HotkeyHint hotkey={shortcut.hotkey} />
                                </div>
                            ))}
                        </section>
                    ))}
                </div>
            </SheetContent>
        </Sheet>
    )
}
