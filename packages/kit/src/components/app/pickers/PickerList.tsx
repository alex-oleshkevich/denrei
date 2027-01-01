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
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { useHasPhoneKeyboard, useIsMobile } from "../../../hooks/use-is-mobile"
import { commandScore } from "../../../lib/command-score"
import { useAfterPaint } from "../../../lib/use-after-paint"
import { cn } from "../../../lib/utils"
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "../../ui/command"
import { Dialog, DialogContent } from "../../ui/dialog"
import { Kbd } from "../../ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover"

export type PickerBaseProps = {
    children: ReactElement
    open?: boolean
    onOpenChange?: (open: boolean) => void
    hotkey?: string
    align?: "start" | "center" | "end"
    side?: "top" | "bottom" | "left" | "right"
    /** The sheet title on phones: what the picker changes, e.g. "Assignee". */
    title?: string
}

export type PickerOption = {
    value: string
    label: string
    description?: string
    icon?: ReactNode
    group?: string
    keywords?: string[]
    shortcut?: string
    meta?: ReactNode
    hideOnSearch?: boolean
    disabled?: boolean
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

export const paletteDialogClass =
    "phone-sheet top-[16%] w-[min(460px,100cqw-2rem)] max-w-none translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-none max-md:inset-0 max-md:w-auto max-md:h-auto max-md:translate-x-0 max-md:rounded-none max-md:ring-0 max-md:pt-[env(safe-area-inset-top)]"

const pickerSurface =
    "w-[260px] min-w-(--anchor-width) gap-0 overflow-hidden rounded-lg bg-popover p-0 text-fg-secondary text-ui shadow-high ring-line-secondary max-md:px-0 max-md:[--sheet-title-inset:--spacing(4)]"

export type PickerPopoverProps = {
    /** Left out for a picker that a command opens. */
    trigger?: ReactElement
    open: boolean
    onOpenChange: (open: boolean) => void
    align?: PickerBaseProps["align"]
    side?: PickerBaseProps["side"]
    title?: PickerBaseProps["title"]
    className?: string
    children: ReactNode
}

export function PickerPopover({
    trigger,
    open,
    onOpenChange,
    align = "start",
    side = "bottom",
    title,
    className,
    children,
}: PickerPopoverProps) {
    // The popup is a dialog named by its trigger, so the id must sit on the trigger element whatever component renders it.
    const generatedId = useId()
    const popup = useRef<HTMLDivElement>(null)
    const opener = useRef<HTMLElement | null>(null)
    useEffect(() => {
        if (open) return
        const focused = document.activeElement
        if (!(focused instanceof HTMLElement) || !popup.current?.contains(focused)) return
        focused.blur()
        // A dialog that the choice opens returns focus to what has it now.
        opener.current?.focus({ preventScroll: true })
    }, [open])
    const shownTrigger = trigger ?? (
        <button type="button" tabIndex={-1} aria-label={title} className="absolute size-0 overflow-hidden" />
    )
    const triggerElement = isValidElement<{ id?: string }>(shownTrigger) ? shownTrigger : undefined
    const ownId = triggerElement?.props.id
    const triggerId = ownId ? ownId : generatedId
    const [byTrigger, setByTrigger] = useState(false)
    if (!open && byTrigger) setByTrigger(false)
    // Phones always use the popover: it opens as a bottom sheet wherever its trigger is.
    const isMobile = useIsMobile()
    const hasPhoneKeyboard = useHasPhoneKeyboard()
    const centered = open && !byTrigger && !isMobile
    useLayoutEffect(() => {
        if (!open) return
        let element = document.activeElement
        // A menu item goes away with its menu, so the menu's own button is the opener.
        while (element?.closest('[role="menu"]')) {
            const menuTriggerId = element.closest('[role="menu"]')?.getAttribute("aria-labelledby")
            element = menuTriggerId ? document.getElementById(menuTriggerId) : null
        }
        opener.current = element instanceof HTMLElement ? element : null
    }, [open])
    // A command can open the picker from a hidden trigger, so focus goes back to where it was, then to the trigger.
    const returnFocus = () =>
        opener.current?.isConnected && opener.current !== document.body
            ? opener.current
            : document.getElementById(triggerId)
    const changeFromTrigger = (next: boolean) => {
        if (next) setByTrigger(true)
        onOpenChange(next)
    }
    const namedTrigger = triggerElement && !ownId ? cloneElement(triggerElement, { id: triggerId }) : shownTrigger
    return (
        <>
            <Popover open={open && !centered} onOpenChange={changeFromTrigger}>
                <PopoverTrigger id={triggerId} render={namedTrigger} />
                <PopoverContent
                    ref={popup}
                    initialFocus={hasPhoneKeyboard ? popup : undefined}
                    finalFocus={isMobile ? returnFocus : undefined}
                    // A picker opened from a menu has an empty trigger, so the sheet title names the dialog.
                    {...(isMobile && title ? { "aria-label": title } : { "aria-labelledby": triggerId })}
                    sheetTitle={title}
                    align={align}
                    side={side}
                    sideOffset={4}
                    className={cn(pickerSurface, className)}
                >
                    {children}
                </PopoverContent>
            </Popover>
            <Dialog open={centered} onOpenChange={onOpenChange}>
                <DialogContent
                    ref={popup}
                    aria-labelledby={triggerId}
                    showCloseButton={false}
                    finalFocus={() => {
                        opener.current?.focus({ preventScroll: true })
                        return false
                    }}
                    className={cn(paletteDialogClass, "[--available-height:56vh]")}
                >
                    {children}
                </DialogContent>
            </Dialog>
        </>
    )
}

type PickerInputProps = {
    value: string
    onValueChange: (value: string) => void
    placeholder: string
    hotkey?: string
    maxLength?: number
}

export function PickerInput({ value, onValueChange, placeholder, hotkey, maxLength }: PickerInputProps) {
    // On phones focus would raise the on-screen keyboard over the list, so the field waits for a tap.
    const hasPhoneKeyboard = useHasPhoneKeyboard()
    return (
        <div className="flex h-control shrink-0 items-center gap-2 border-line-primary border-b px-3 max-md:h-touch max-md:px-4">
            <CommandPrimitive.Input
                autoFocus={!hasPhoneKeyboard}
                value={value}
                onValueChange={onValueChange}
                placeholder={placeholder}
                maxLength={maxLength}
                className="h-full min-w-0 flex-1 bg-transparent text-fg-primary text-ui outline-none placeholder:text-fg-tertiary"
            />
            {hotkey && <Kbd className="max-md:hidden">{hotkey}</Kbd>}
        </div>
    )
}

function groupOptions(options: readonly PickerOption[]) {
    const groups = new Map<string, PickerOption[]>()
    for (const option of options) {
        const key = option.group ?? ""
        const list = groups.get(key)
        if (list) list.push(option)
        else groups.set(key, [option])
    }
    return [...groups]
}

export const pickerItem =
    "press-row relative flex cursor-default select-none items-center outline-hidden h-item gap-2.5 rounded-md px-2.5 py-0 max-md:px-3 text-fg-secondary text-ui max-md:text-row data-selected:bg-band data-selected:text-fg-primary [&_svg:not([class*='size-'])]:size-3.5"

export type PickerListProps = {
    options: readonly PickerOption[]
    isSelected: (value: string) => boolean
    onSelect: (value: string) => void
    placeholder: string
    hotkey?: string
    searchable?: boolean
    emptyText?: string
    onCreate?: (name: string) => unknown
    createVerb?: string
    maxLength?: number
    shouldFilter?: boolean
}

const CREATE_VALUE = "__create__"
const FIRST_PAINT_OPTIONS = 8

export const PickerList = memo(function PickerList({
    options,
    isSelected,
    onSelect,
    placeholder,
    hotkey,
    searchable = true,
    emptyText = "No results",
    onCreate,
    createVerb = "Create",
    maxLength,
    shouldFilter,
}: PickerListProps) {
    const [search, setSearch] = useState("")
    const newName = search.trim()
    const canCreate =
        onCreate !== undefined &&
        newName !== "" &&
        !options.some((option) => option.value === newName || option.label.toLowerCase() === newName.toLowerCase())
    const create = () => {
        void Promise.resolve(onCreate?.(newName)).then(
            () => setSearch(""),
            () => undefined,
        )
    }
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (search || event.metaKey || event.ctrlKey || event.altKey) return
        const root = event.currentTarget
        const activeItem = root.querySelector(`[cmdk-item][aria-selected="true"]`)
        const active = activeItem?.getAttribute("data-value")
        if (event.key === " " && active) {
            event.preventDefault()
            if (activeItem?.getAttribute("aria-disabled") !== "true") onSelect(active)
            return
        }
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
        // cmdk 1.1.1 sets aria-activedescendant one step late for a controlled value, so cmdk owns it and a pointer move selects.
        if (next)
            root.querySelector(`[cmdk-item][data-value="${CSS.escape(next.value)}"]`)?.dispatchEvent(
                new PointerEvent("pointermove", { bubbles: true }),
            )
    }
    const allShown = search ? options.filter((option) => !option.hideOnSearch) : options
    const afterPaint = useAfterPaint()
    const firstPaintCount = Math.max(
        FIRST_PAINT_OPTIONS,
        allShown.map((option) => isSelected(option.value)).lastIndexOf(true) + 1,
    )
    const shown = afterPaint ? allShown : allShown.slice(0, firstPaintCount)
    const focusRoot = useCallback((element: HTMLDivElement | null) => element?.focus({ preventScroll: true }), [])
    return (
        <Command
            // Names the search field; cmdk labels it from this, not from the placeholder.
            label={placeholder}
            ref={searchable ? undefined : focusRoot}
            tabIndex={searchable ? undefined : -1}
            aria-label={searchable ? undefined : placeholder}
            loop
            shouldFilter={shouldFilter}
            filter={(_value, search, keywords) => commandScore(keywords?.join(" ") ?? "", search)}
            defaultValue={options.find((option) => isSelected(option.value))?.value}
            onKeyDown={onKeyDown}
            className="rounded-none! bg-transparent p-0 outline-none"
        >
            {searchable && (
                <PickerInput
                    value={search}
                    onValueChange={setSearch}
                    placeholder={placeholder}
                    hotkey={hotkey}
                    maxLength={maxLength}
                />
            )}
            <CommandList className="max-h-[min(296px,calc(var(--available-height)-3rem))] p-1 max-md:max-h-[calc(var(--available-height)-3rem)]">
                {groupOptions(shown).map(([group, items]) => (
                    <CommandGroup
                        key={group}
                        heading={group || undefined}
                        className="p-0 **:[[cmdk-group-heading]]:px-2 max-md:**:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-2 **:[[cmdk-group-heading]]:pb-1 **:[[cmdk-group-heading]]:text-fg-tertiary **:[[cmdk-group-heading]]:text-meta"
                    >
                        {items.map((option) => (
                            <PickerItem
                                key={option.value}
                                option={option}
                                selected={isSelected(option.value)}
                                onSelect={onSelect}
                            />
                        ))}
                    </CommandGroup>
                ))}
                {canCreate && (
                    <CommandItem value={CREATE_VALUE} forceMount onSelect={create} className={pickerItem}>
                        <span className="min-w-0 flex-1 truncate">
                            {createVerb} "{newName}"
                        </span>
                    </CommandItem>
                )}
            </CommandList>
            {!canCreate && <CommandEmpty className="py-4 text-fg-tertiary text-ui">{emptyText}</CommandEmpty>}
        </Command>
    )
})

type PickerItemProps = { option: PickerOption; selected: boolean; onSelect: (value: string) => void }

const PickerItem = memo(function PickerItem({ option, selected, onSelect }: PickerItemProps) {
    return (
        <CommandPrimitive.Item
            value={option.value}
            keywords={option.keywords ? [option.label, ...option.keywords] : [option.label]}
            onSelect={onSelect}
            disabled={option.disabled}
            data-checked={selected}
            className={cn(
                pickerItem,
                "data-[disabled=true]:opacity-50",
                option.description && "h-auto min-h-item py-1.5",
            )}
        >
            {option.icon && <span className="grid size-4 shrink-0 place-items-center">{option.icon}</span>}
            {option.description ? (
                <span className="flex min-w-0 flex-1 flex-col">
                    <span title={option.label} className="line-clamp-2 text-fg-primary">
                        {option.label}
                    </span>
                    <span className="text-fg-tertiary text-meta">{option.description}</span>
                </span>
            ) : (
                <span title={option.label} className="min-w-0 flex-1 truncate">
                    {option.label}
                </span>
            )}
            <PickerTrail selected={selected} shortcut={option.shortcut} meta={option.meta} />
        </CommandPrimitive.Item>
    )
})

export type PickerTrailProps = { selected?: boolean; shortcut?: string; meta?: ReactNode }

export function PickerTrail({ selected, shortcut, meta }: PickerTrailProps) {
    return (
        <span
            data-slot="command-shortcut"
            className="ml-auto flex shrink-0 items-center gap-2 text-fg-tertiary text-meta"
        >
            {meta}
            {selected && <Check aria-label="Selected" className="size-3.5 text-fg-primary" />}
            {shortcut && <span className="w-3 text-center tabular-nums max-md:hidden">{shortcut}</span>}
        </span>
    )
}
