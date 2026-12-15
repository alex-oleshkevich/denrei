import { paletteDialogClass } from "@denrei/kit/components/app/pickers"
import {
    Command,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandShortcut,
} from "@denrei/kit/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@denrei/kit/components/ui/dialog"
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { HotkeyHint, type HotkeyHintProps } from "@/commands/HotkeyHint"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { groupBySection } from "./group-by-section"
import { rankItems } from "./rank-items"

export type CommandMenuItem = {
    id: string
    title: string
    section: string
    hotkey?: HotkeyHintProps["hotkey"]
    keywords?: readonly string[]
    detail?: string
}

export type CommandMenuSearchStatus = "idle" | "pending" | "failed"

export type CommandMenuProps<T extends CommandMenuItem> = {
    open: boolean
    subject?: string
    onOpenChange: (open: boolean) => void
    commands: readonly T[]
    places: readonly T[]
    resources: readonly T[]
    searchStatus: CommandMenuSearchStatus
    onQueryChange: (query: string) => void
    onSelect: (item: T) => void
}

const SEARCH_DEBOUNCE_MS = 150
const MIN_SEARCH_CHARS = 2
const SEARCH_MAX_CHARS = 100
const RESOURCE_SECTIONS = ["Issues", "Epics", "Pages", "Projects", "Sessions", "Settings"]

function CommandMenuView<T extends CommandMenuItem>({
    open,
    subject,
    onOpenChange,
    commands,
    places,
    resources,
    searchStatus,
    onQueryChange,
    onSelect,
}: CommandMenuProps<T>) {
    const [search, setSearch] = useState("")
    const [selected, setSelected] = useState("")
    const popup = useRef<HTMLDivElement>(null)
    const typed = search.trim()
    const debounced = useDebouncedValue(typed, SEARCH_DEBOUNCE_MS)
    const query = useDeferredValue(typed)

    useLayoutEffect(() => {
        if (!open) return
        setSearch("")
        setSelected("")
    }, [open])

    useEffect(() => {
        if (open) return
        const focused = document.activeElement
        if (focused instanceof HTMLElement && popup.current?.contains(focused)) focused.blur()
    }, [open])

    const sentQuery = typed.length >= MIN_SEARCH_CHARS && debounced.length >= MIN_SEARCH_CHARS ? debounced : ""
    useEffect(() => onQueryChange(sentQuery), [sentQuery, onQueryChange])

    const groups = useMemo(() => {
        const commandGroups = groupBySection(commands)
            .map(([section, items]) => [section, rankItems(items, query)] as const)
            .filter(([, items]) => items.length > 0)
        const rank = (section: string) => {
            const index = RESOURCE_SECTIONS.indexOf(section)
            return index === -1 ? RESOURCE_SECTIONS.length : index
        }
        const resourceGroups = groupBySection([...resources, ...(query === "" ? [] : rankItems(places, query))]).sort(
            ([a], [b]) => rank(a) - rank(b),
        )
        return [...commandGroups, ...resourceGroups]
    }, [commands, places, resources, query])

    const visibleIds = useMemo(() => groups.flatMap(([, items]) => items.map((item) => item.id)), [groups])
    const activeValue = visibleIds.includes(selected) ? selected : (visibleIds[0] ?? "")

    const rows = useMemo(
        () =>
            groups.map(([section, items]) => (
                <CommandGroup key={section} heading={section}>
                    {items.map((item) => (
                        <CommandItem key={item.id} value={item.id} onSelect={() => onSelect(item)}>
                            <span className="truncate">{item.title}</span>
                            {item.hotkey ? (
                                <CommandShortcut>
                                    <HotkeyHint hotkey={item.hotkey} />
                                </CommandShortcut>
                            ) : (
                                item.detail && (
                                    <CommandShortcut className="shrink-0 tracking-normal">
                                        {item.detail}
                                    </CommandShortcut>
                                )
                            )}
                        </CommandItem>
                    ))}
                </CommandGroup>
            )),
        [groups, onSelect],
    )

    const isSearching = typed.length >= MIN_SEARCH_CHARS && (debounced !== typed || searchStatus === "pending")
    let statusText = ""
    if (searchStatus === "failed") statusText = "Search failed"
    else if (visibleIds.length === 0) statusText = isSearching ? "Searching…" : "No results"

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent ref={popup} showCloseButton={false} keepMounted className={paletteDialogClass}>
                <DialogHeader className="sr-only">
                    <DialogTitle>Command menu</DialogTitle>
                    <DialogDescription>Search for a command to run</DialogDescription>
                </DialogHeader>
                <Command shouldFilter={false} value={activeValue} onValueChange={setSelected}>
                    {subject && (
                        <p
                            title={subject}
                            className="mx-3 mt-3 w-fit max-w-[calc(100%-1.5rem)] truncate rounded-md bg-band px-2 py-0.5 text-fg-secondary text-meta"
                        >
                            {subject}
                        </p>
                    )}
                    <CommandInput
                        value={search}
                        onValueChange={(value) => {
                            setSearch(value)
                            setSelected("")
                        }}
                        maxLength={SEARCH_MAX_CHARS}
                        placeholder="Type a command or search…"
                    />
                    <CommandList className="max-h-[min(420px,56vh)] scroll-py-2 px-2 py-2">{rows}</CommandList>
                    <p role="status" className="py-6 text-center text-fg-tertiary text-ui empty:hidden">
                        {statusText}
                    </p>
                </Command>
            </DialogContent>
        </Dialog>
    )
}

export const CommandMenu = memo(CommandMenuView) as typeof CommandMenuView
