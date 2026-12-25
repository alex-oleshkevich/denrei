import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from "@denrei/kit/components/ui/command"
import { type ReactNode, useLayoutEffect, useRef } from "react"

export type SuggestionListItem = { id: string; label: string; group: string; icon?: ReactNode; hint?: string }

export type SuggestionListProps = {
    label: string
    empty: string
    items: readonly SuggestionListItem[]
    active: string
    onActiveChange: (id: string) => void
    onActiveOption: (option: HTMLElement | undefined) => void
    onPick: (id: string) => void
}

export function SuggestionList({
    label,
    empty,
    items,
    active,
    onActiveChange,
    onActiveOption,
    onPick,
}: SuggestionListProps) {
    const listRef = useRef<HTMLDivElement>(null)

    useLayoutEffect(() => {
        const option = listRef.current?.querySelector<HTMLElement>(`[data-value="${active}"]`) ?? undefined
        option?.scrollIntoView({ block: "nearest" })
        onActiveOption(option)
    })

    const groups = new Map<string, SuggestionListItem[]>()
    for (const item of items) {
        const group = groups.get(item.group)
        if (group) group.push(item)
        else groups.set(item.group, [item])
    }

    return (
        <Command
            shouldFilter={false}
            value={active}
            onValueChange={onActiveChange}
            onMouseDown={(event) => event.preventDefault()}
            tabIndex={0}
            className="no-scrollbar max-h-[320px] w-[min(300px,100vw-1rem)] overflow-y-auto rounded-lg! p-0 shadow-high ring-1 ring-line-secondary"
        >
            {items.length === 0 ? (
                <p className="px-2 py-3 text-center text-fg-tertiary text-ui">{empty}</p>
            ) : (
                <CommandList ref={listRef} label={label} className="max-h-none overflow-visible p-1">
                    {[...groups].map(([group, groupItems]) => (
                        <CommandGroup
                            key={group}
                            heading={group}
                            className="p-0 **:[[cmdk-group-heading]]:text-fg-tertiary **:[[cmdk-group-heading]]:text-meta"
                        >
                            {groupItems.map((item) => (
                                <CommandItem
                                    key={item.id}
                                    value={item.id}
                                    onSelect={onPick}
                                    className="h-item gap-2.5 rounded-md px-2.5 py-0 text-fg-secondary text-ui data-selected:bg-band data-selected:text-fg-primary"
                                >
                                    <span className="grid size-4 shrink-0 place-items-center text-fg-tertiary [&_svg]:size-3.5">
                                        {item.icon}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                    {item.hint && (
                                        <CommandShortcut className="max-w-[45%] shrink-0 truncate text-fg-tertiary text-meta">
                                            {item.hint}
                                        </CommandShortcut>
                                    )}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    ))}
                </CommandList>
            )}
        </Command>
    )
}
