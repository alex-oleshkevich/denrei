import { ChevronDown } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { cn } from "../../../lib/utils"
import { Button } from "../../ui/button"
import { PickerList, type PickerOption, PickerPopover } from "../pickers/PickerList"

const SEARCH_THRESHOLD = 7
const MAX_SHOWN_OPTIONS = 50
const OPTIONS_BEFORE_CURRENT = 3
// cmdk never matches or highlights an item whose value is empty.
const EMPTY_VALUE = "__empty__"

export const selectTriggerClass =
    "press-shrink flex h-control min-w-0 max-w-full items-center gap-1.5 rounded-md bg-settings-control px-2 text-fg-secondary text-ui outline-none transition-colors duration-150 hover:bg-settings-control-hover hover:text-fg-primary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus aria-expanded:bg-settings-control-hover disabled:pointer-events-none disabled:text-fg-tertiary"

export type SelectOption<T extends string> = Omit<PickerOption, "value"> & { value: T }

export type OptionSelectProps<T extends string> = {
    value: T
    options: readonly SelectOption<T>[]
    onChange: (value: T) => void
    label: string
    /** An icon button as the trigger in place of the value. */
    icon?: ReactNode
    align?: "start" | "center" | "end"
    disabled?: boolean
    className?: string
    /** Typed text that matches no option can be chosen as the value. */
    allowCustom?: boolean
    /** The trigger text of an `allowCustom` select with no value. */
    placeholder?: string
    emptyText?: string
    maxLength?: number
}

export function OptionSelect<T extends string>({
    value,
    options,
    onChange,
    label,
    icon,
    align,
    disabled,
    className,
    allowCustom,
    placeholder,
    emptyText,
    maxLength,
}: OptionSelectProps<T>) {
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState("")
    // A typed value stays in the list, or Enter on the reopened list would replace it. An empty list keeps its message.
    const listed = useMemo(
        () =>
            allowCustom && value && options.length > 0 && !options.some((option) => option.value === value)
                ? [...options, { value, label: value }]
                : options,
        [allowCustom, options, value],
    )
    const current = listed.find((option) => option.value === value)
    const isLong = listed.length > MAX_SHOWN_OPTIONS
    // A long list shows the options from just before the current one, or the first matches of the search, so it opens in a frame.
    const shown = useMemo(() => {
        if (!isLong) return listed
        const needle = search.trim().toLowerCase()
        if (needle)
            return listed
                .filter((option) =>
                    [option.label, ...(option.keywords ?? [])].some((text) => text.toLowerCase().includes(needle)),
                )
                .slice(0, MAX_SHOWN_OPTIONS)
        const start = Math.max(0, listed.findIndex((option) => option.value === value) - OPTIONS_BEFORE_CURRENT)
        return listed.slice(start, start + MAX_SHOWN_OPTIONS)
    }, [isLong, listed, search, value])
    const changeOpen = (next: boolean) => {
        setOpen(next)
        if (!next) setSearch("")
    }
    const onSelect = (picked: string) => {
        const next = picked === EMPTY_VALUE ? "" : picked
        changeOpen(false)
        if (next !== value) onChange(next as T)
    }
    return (
        <PickerPopover
            open={open}
            onOpenChange={changeOpen}
            align={align}
            title={label}
            className={cn(options.some((option) => option.description) && "w-80")}
            trigger={
                icon ? (
                    <Button
                        variant="ghost"
                        size="icon"
                        disabled={disabled}
                        aria-label={`${label}: ${current?.label}`}
                        className={className}
                    >
                        {icon}
                    </Button>
                ) : (
                    <button type="button" disabled={disabled} className={cn(selectTriggerClass, className)}>
                        <span className="truncate">
                            <span className="sr-only">{label}: </span>
                            {current?.label ?? (allowCustom && (value || placeholder))}
                        </span>
                        <ChevronDown aria-hidden className="ml-auto size-3 shrink-0 text-fg-tertiary" />
                    </button>
                )
            }
        >
            <div
                className="flex min-h-0 flex-col"
                onInput={(event) => {
                    if (event.target instanceof HTMLInputElement) setSearch(event.target.value)
                }}
            >
                <PickerList
                    searchable={allowCustom || listed.length > SEARCH_THRESHOLD}
                    options={shown.map((option) => (option.value ? option : { ...option, value: EMPTY_VALUE }))}
                    isSelected={(optionValue) => optionValue === (value || EMPTY_VALUE)}
                    onSelect={onSelect}
                    placeholder={`${label}…`}
                    shouldFilter={isLong ? false : undefined}
                    onCreate={allowCustom ? onSelect : undefined}
                    createVerb="Use"
                    emptyText={emptyText}
                    maxLength={maxLength}
                />
            </div>
        </PickerPopover>
    )
}
