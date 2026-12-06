import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandShortcut,
} from "@denrei/kit/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@denrei/kit/components/ui/dialog"
import type { LucideIcon } from "lucide-react"
import { groupBySection } from "./group-by-section"
import { HotkeyHint, type HotkeyHintProps } from "./HotkeyHint"

export type CommandMenuItem = {
    id: string
    title: string
    section: string
    icon: LucideIcon
    hotkey?: HotkeyHintProps["hotkey"]
}

export type CommandMenuProps<T extends CommandMenuItem> = {
    open: boolean
    onOpenChange: (open: boolean) => void
    commands: readonly T[]
    onSelect: (command: T) => void
}

export function CommandMenu<T extends CommandMenuItem>({
    open,
    onOpenChange,
    commands,
    onSelect,
}: CommandMenuProps<T>) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                showCloseButton={false}
                className="top-[16%] w-[min(460px,100cqw-2rem)] max-w-none translate-y-0 gap-0 overflow-hidden p-0 max-[48rem]:top-0 max-[48rem]:left-0 max-[48rem]:w-full max-[48rem]:translate-x-0 max-[48rem]:rounded-t-none sm:max-w-none"
            >
                <DialogHeader className="sr-only">
                    <DialogTitle>Command menu</DialogTitle>
                    <DialogDescription>Search for a command to run</DialogDescription>
                </DialogHeader>
                <Command>
                    <CommandInput placeholder="Type a command or search…" />
                    <CommandEmpty>No results</CommandEmpty>
                    <CommandList className="max-h-[min(420px,56vh)] scroll-py-2 px-2 py-2">
                        {groupBySection(commands).map(([section, items]) => (
                            <CommandGroup key={section} heading={section}>
                                {items.map((command) => (
                                    <CommandItem
                                        key={command.id}
                                        value={command.title}
                                        onSelect={() => onSelect(command)}
                                    >
                                        <command.icon />
                                        {command.title}
                                        {command.hotkey && (
                                            <CommandShortcut>
                                                <HotkeyHint hotkey={command.hotkey} />
                                            </CommandShortcut>
                                        )}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        ))}
                    </CommandList>
                </Command>
            </DialogContent>
        </Dialog>
    )
}
