import { memo, useMemo } from "react"
import { HueDot, type LabelData } from "../pills"
import { type PickerBaseProps, PickerList, type PickerOption, PickerPopover, usePickerOpen } from "./PickerList"

export type LabelOption = LabelData & { group?: string }

export type LabelPickerProps = PickerBaseProps & {
    labels: readonly LabelOption[]
    value: readonly string[]
    onChange: (labelIds: string[]) => void
    onCreate?: (name: string) => unknown
    placeholder?: string
}

const LABEL_NAME_MAX_LENGTH = 64

export const LabelPicker = memo(function LabelPicker({
    labels,
    value,
    onChange,
    onCreate,
    placeholder = "Add labels…",
    children,
    open,
    onOpenChange,
    hotkey = "L",
    align,
    side,
    restoreFocus,
}: LabelPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () =>
            [...labels]
                .sort((a, b) => (a.group ? 1 : 0) - (b.group ? 1 : 0))
                .map((label) => ({
                    value: label.label_id,
                    label: label.name,
                    group: label.group,
                    keywords: label.group ? [label.group] : undefined,
                    icon: <HueDot hue={label.hue} />,
                })),
        [labels],
    )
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
                options={options}
                isSelected={(labelId) => value.includes(labelId)}
                onSelect={(labelId) =>
                    onChange(value.includes(labelId) ? value.filter((id) => id !== labelId) : [...value, labelId])
                }
                placeholder={placeholder}
                hotkey={hotkey}
                emptyText="No labels found"
                onCreate={onCreate}
                maxLength={LABEL_NAME_MAX_LENGTH}
            />
        </PickerPopover>
    )
})
