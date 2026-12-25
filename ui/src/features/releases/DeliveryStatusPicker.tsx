import { type PickerBaseProps, PickerList, PickerPopover, usePickerOpen } from "@denrei/kit/components/app/pickers"
import { useMemo } from "react"
import { type DeliveryStatus, DeliveryStatusIcon } from "@/features/apps"
import { statusOptions } from "@/features/issues/StatusPicker"

export type DeliveryStatusPickerProps = Omit<PickerBaseProps, "title"> & {
    value: string
    statuses: readonly DeliveryStatus[]
    onChange: (delivery_status_id: string) => void
}

export function DeliveryStatusPicker({
    value,
    statuses,
    onChange,
    children,
    open,
    onOpenChange,
    ...popover
}: DeliveryStatusPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo(
        () =>
            statusOptions(
                statuses.map((status) => ({ ...status, id: status.delivery_status_id })),
                (status) => <DeliveryStatusIcon status={status} />,
            ),
        [statuses],
    )
    return (
        <PickerPopover {...popover} trigger={children} open={isOpen} onOpenChange={setOpen} title="Delivery status">
            <PickerList
                options={options}
                isSelected={(id) => id === value}
                onSelect={(id) => {
                    // The change comes first: closing ends the command that opened the picker.
                    if (id !== value) onChange(id)
                    setOpen(false)
                }}
                placeholder="Change delivery status…"
            />
        </PickerPopover>
    )
}
