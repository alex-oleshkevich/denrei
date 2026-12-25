import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo } from "react"
import { TYPE_LABELS, TypeIcon } from "./issue-icons"
import type { IssueType } from "./issues-data"

export type TypePickerProps = Omit<PickerBaseProps, "title"> & {
    value: IssueType | undefined
    onChange: (type: IssueType) => void
}

const OPTIONS: readonly PickerOption[] = (Object.keys(TYPE_LABELS) as IssueType[]).map((type) => ({
    value: type,
    label: TYPE_LABELS[type],
    icon: <TypeIcon type={type} />,
}))

export const TypePicker = memo(function TypePicker({
    value,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey = "T",
    align,
    side,
}: TypePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    return (
        <PickerPopover trigger={children} open={isOpen} onOpenChange={setOpen} align={align} side={side} title="Type">
            <PickerList
                options={OPTIONS}
                isSelected={(option) => option === value}
                onSelect={(option) => {
                    setOpen(false)
                    if (option !== value) onChange(option as IssueType)
                }}
                placeholder="Change type…"
                hotkey={hotkey}
                searchable={false}
            />
        </PickerPopover>
    )
})
