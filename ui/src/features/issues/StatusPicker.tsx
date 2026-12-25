import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, type ReactNode, useMemo } from "react"
import { StatusIcon, type StatusIconData } from "./issue-icons"

export type StatusPickerStatus = StatusIconData & { id: string; group?: string }

export function statusOptions<S extends { id: string; name: string; category: string; group?: string }>(
    statuses: readonly S[],
    iconOf: (status: S) => ReactNode,
): PickerOption[] {
    return statuses.map((status, index) => ({
        value: status.id,
        label: status.name,
        group: status.group,
        keywords: [status.category],
        icon: iconOf(status),
        shortcut: index < 9 ? String(index + 1) : undefined,
    }))
}

export type StatusPickerProps = Omit<PickerBaseProps, "title"> & {
    value: string
    onChange: (statusId: string) => void
    statuses: readonly StatusPickerStatus[]
}

export const StatusPicker = memo(function StatusPicker({
    value,
    onChange,
    statuses,
    children,
    open,
    onOpenChange,
    hotkey = "S",
    align,
    side,
}: StatusPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo(() => statusOptions(statuses, (status) => <StatusIcon status={status} />), [statuses])
    return (
        <PickerPopover trigger={children} open={isOpen} onOpenChange={setOpen} align={align} side={side} title="Status">
            <PickerList
                options={options}
                isSelected={(id) => id === value}
                onSelect={(id) => {
                    setOpen(false)
                    if (id !== value) onChange(id)
                }}
                placeholder="Change status…"
                hotkey={hotkey}
            />
        </PickerPopover>
    )
})
