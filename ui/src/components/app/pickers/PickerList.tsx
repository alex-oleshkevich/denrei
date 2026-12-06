import { Command as CommandPrimitive } from "cmdk"
import { Check } from "lucide-react"
import {
    cloneElement,
    isValidElement,
    type KeyboardEvent,
    memo,
    type ReactElement,
    type ReactNode,
    useCallback,
    useId,
    useState,
} from "react"
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export type PickerBaseProps = {
    children: ReactElement
    open?: boolean
    onOpenChange?: (open: boolean) => void
    hotkey?: string
    align?: "start" | "center" | "end"
    side?: "top" | "bottom" | "left" | "right"
    restoreFocus?: boolean
}

export type PickerOption = {
    value: string
    label: string
    icon?: ReactNode
    keywords?: string[]
    shortcut?: string
}

export function usePickerOpen(open: boolean | undefined, onOpenChange: ((open: boolean) => void) | undefined) {
    const [inner, setInner] = useState(false)
    const controlled = open !== undefined
    const setOpen = useCallback(
        (next: boolean) => {
            if (!controlled) setInner(next)
            onOpenChange?.(next)
        },
        [controlled, onOpenChange],
    )
    return [controlled ? open : inner, setOpen] as const
}

const pickerSurface =
    "w-[260px] gap-0 overflow-hidden rounded-lg bg-popover p-0 text-fg-secondary text-ui shadow-high ring-line-secondary"

export type PickerPopoverProps = {
    trigger: ReactElement
    open: boolean
    onOpenChange: (open: boolean) => void
    align?: PickerBaseProps["align"]
    side?: PickerBaseProps["side"]
    restoreFocus?: PickerBaseProps["restoreFocus"]
    children: ReactNode
}

export function PickerPopover({
    trigger,
    open,
    onOpenChange,
    align = "start",
    side = "bottom",
    restoreFocus = true,
    children,
}: PickerPopoverProps) {
    // The popup is a dialog named by its trigger, so the id must sit on the trigger element whatever component renders it.
    const generatedId = useId()
    const triggerElement = isValidElement<{ id?: string }>(trigger) ? trigger : undefined
    const ownId = triggerElement?.props.id
    const triggerId = ownId ? ownId : generatedId
    const namedTrigger = triggerElement && !ownId ? cloneElement(triggerElement, { id: triggerId }) : trigger
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger id={triggerId} render={namedTrigger} />
            <PopoverContent
                aria-labelledby={triggerId}
                align={align}
                side={side}
                sideOffset={4}
                finalFocus={restoreFocus}
                className={pickerSurface}
            >
                {children}
            </PopoverContent>
        </Popover>
    )
}

type PickerInputProps = { value: string; onValueChange: (value: string) => void; placeholder: string; hotkey?: string }

function PickerInput({ value, onValueChange, placeholder, hotkey }: PickerInputProps) {
    return (
        <div className="flex h-control shrink-0 items-center gap-2 border-line-primary border-b px-3">
            <CommandPrimitive.Input
                autoFocus
                value={value}
                onValueChange={onValueChange}
                placeholder={placeholder}
                className="h-full min-w-0 flex-1 bg-transparent text-fg-primary text-ui outline-none placeholder:text-fg-tertiary"
            />
            {hotkey && <Kbd>{hotkey}</Kbd>}
        </div>
    )
}

const pickerItem =
    "h-item gap-2.5 rounded-md px-2.5 py-0 text-fg-secondary text-ui data-selected:bg-band data-selected:text-fg-primary [&_svg:not([class*='size-'])]:size-3.5"

export type PickerListProps = {
    options: readonly PickerOption[]
    isSelected: (value: string) => boolean
    onSelect: (value: string) => void
    placeholder: string
    hotkey?: string
    searchable?: boolean
    emptyText?: string
}

export const PickerList = memo(function PickerList({
    options,
    isSelected,
    onSelect,
    placeholder,
    hotkey,
    searchable = true,
    emptyText = "No results",
}: PickerListProps) {
    const [search, setSearch] = useState("")
    const [active, setActive] = useState(() => options.find((option) => isSelected(option.value))?.value ?? "")
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (search || event.metaKey || event.ctrlKey || event.altKey) return
        const hit = options.find((option) => option.shortcut === event.key)
        if (hit) {
            event.preventDefault()
            onSelect(hit.value)
            return
        }
        if (searchable || event.key.length !== 1 || event.key === " ") return
        const letter = event.key.toLowerCase()
        const starts = options.filter((option) => option.label.toLowerCase().startsWith(letter))
        const at = starts.findIndex((option) => option.value === active)
        const next = starts[(at + 1) % starts.length]
        if (next) setActive(next.value)
    }
    const focusRoot = useCallback((element: HTMLDivElement | null) => element?.focus({ preventScroll: true }), [])
    return (
        <Command
            ref={searchable ? undefined : focusRoot}
            tabIndex={searchable ? undefined : -1}
            aria-label={searchable ? undefined : placeholder}
            loop
            value={active}
            onValueChange={setActive}
            onKeyDown={onKeyDown}
            className="rounded-none! bg-transparent p-0 outline-none"
        >
            {searchable && (
                <PickerInput value={search} onValueChange={setSearch} placeholder={placeholder} hotkey={hotkey} />
            )}
            <CommandList className="max-h-[296px] p-1">
                <CommandEmpty className="py-4 text-fg-tertiary text-ui">{emptyText}</CommandEmpty>
                <CommandGroup className="p-0">
                    {options.map((option) => (
                        <PickerItem
                            key={option.value}
                            option={option}
                            selected={isSelected(option.value)}
                            onSelect={onSelect}
                        />
                    ))}
                </CommandGroup>
            </CommandList>
        </Command>
    )
})

type PickerItemProps = { option: PickerOption; selected: boolean; onSelect: (value: string) => void }

const PickerItem = memo(function PickerItem({ option, selected, onSelect }: PickerItemProps) {
    return (
        <CommandItem
            value={option.value}
            keywords={option.keywords ? [option.label, ...option.keywords] : [option.label]}
            onSelect={onSelect}
            data-checked={selected}
            className={pickerItem}
        >
            {option.icon && <span className="grid size-4 shrink-0 place-items-center">{option.icon}</span>}
            <span className="min-w-0 flex-1 truncate">{option.label}</span>
            <span
                data-slot="command-shortcut"
                className="ml-auto flex shrink-0 items-center gap-2 text-fg-tertiary text-meta"
            >
                {selected && <Check aria-label="Selected" className="size-3.5 text-fg-primary" />}
                {option.shortcut && <span className="w-3 text-center tabular-nums">{option.shortcut}</span>}
            </span>
        </CommandItem>
    )
})
