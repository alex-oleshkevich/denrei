import { ChevronDown } from "lucide-react"
import { useState } from "react"
import { cn } from "../../../lib/utils"
import { PickerList, type PickerOption, PickerPopover } from "../pickers/PickerList"

const SEARCH_THRESHOLD = 7

export const selectTriggerClass =
    "flex h-control min-w-0 max-w-full items-center gap-1.5 rounded-md bg-settings-control px-2 text-fg-secondary text-ui outline-none transition-colors duration-150 hover:bg-settings-control-hover hover:text-fg-primary hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus aria-expanded:bg-settings-control-hover disabled:pointer-events-none disabled:text-fg-tertiary"

export type SelectOption<T extends string> = Omit<PickerOption, "value"> & { value: T }

export type OptionSelectProps<T extends string> = {
    value: T
    options: readonly SelectOption<T>[]
    onChange: (value: T) => void
    label: string
    align?: "start" | "center" | "end"
    disabled?: boolean
    className?: string
}

export function OptionSelect<T extends string>({
    value,
    options,
    onChange,
    label,
    align,
    disabled,
    className,
}: OptionSelectProps<T>) {
    const [open, setOpen] = useState(false)
    const current = options.find((option) => option.value === value)
    const onSelect = (next: string) => {
        setOpen(false)
        if (next !== value) onChange(next as T)
    }
    return (
        <PickerPopover
            open={open}
            onOpenChange={setOpen}
            align={align}
            className={cn("min-w-(--anchor-width)", options.some((option) => option.description) && "w-80")}
            trigger={
                <button type="button" disabled={disabled} className={cn(selectTriggerClass, className)}>
                    <span className="truncate">
                        <span className="sr-only">{label}: </span>
                        {current?.label}
                    </span>
                    <ChevronDown aria-hidden className="ml-auto size-3 shrink-0 text-fg-tertiary" />
                </button>
            }
        >
            <PickerList
                searchable={options.length > SEARCH_THRESHOLD}
                options={options}
                isSelected={(optionValue) => optionValue === value}
                onSelect={onSelect}
                placeholder={`${label}…`}
            />
        </PickerPopover>
    )
}
