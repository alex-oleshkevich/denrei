import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo } from "react"
import { PRIORITY_LABELS, PriorityIcon } from "./issue-icons"

export type PriorityPickerProps = PickerBaseProps & {
    value: number
    onChange: (priority: number) => void
}

const OPTIONS: readonly PickerOption[] = PRIORITY_LABELS.map((label, priority) => ({
    value: String(priority),
    label,
    icon: <PriorityIcon priority={priority} />,
    shortcut: String(priority),
}))

export const PriorityPicker = memo(function PriorityPicker({
    value,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey = "P",
    align,
    restoreFocus,
    side,
}: PriorityPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            restoreFocus={restoreFocus}
        >
            <PickerList
                options={OPTIONS}
                isSelected={(option) => option === String(value)}
                onSelect={(option) => {
                    setOpen(false)
                    const next = Number(option)
                    if (next !== value) onChange(next)
                }}
                placeholder="Change priority…"
                hotkey={hotkey}
            />
        </PickerPopover>
    )
})
