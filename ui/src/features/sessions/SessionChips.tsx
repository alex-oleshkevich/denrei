import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers/PickerList"
import { Chip } from "@denrei/kit/components/app/pills"
import { ChevronDown } from "lucide-react"
import { memo, useMemo, useState } from "react"
import type { Choice } from "./sessions-data"

const DEFAULT_VALUE = "__default"

export type ChoiceChipProps = {
    title: string
    defaultLabel: string | null
    choices: readonly Choice[]
    value: string | null
    disabled?: boolean
    onChange: (next: string | null) => void
}

export const ChoiceChip = memo(function ChoiceChip({
    title,
    defaultLabel,
    choices,
    value,
    disabled,
    onChange,
}: ChoiceChipProps) {
    const [open, setOpen] = useState(false)
    const options = useMemo<PickerOption[]>(
        () => [
            ...(defaultLabel === null ? [] : [{ value: DEFAULT_VALUE, label: defaultLabel }]),
            ...choices.map((choice) => ({ value: choice.id, label: choice.name })),
        ],
        [choices, defaultLabel],
    )

    return (
        <PickerPopover
            open={open}
            onOpenChange={setOpen}
            side="top"
            trigger={
                <Chip
                    title={title}
                    disabled={disabled}
                    label={choices.find((choice) => choice.id === value)?.name ?? defaultLabel ?? title}
                    icon={<ChevronDown />}
                    className="flex-row-reverse"
                />
            }
        >
            <PickerList
                options={options}
                searchable={false}
                isSelected={(option) => option === (value ?? DEFAULT_VALUE)}
                onSelect={(option) => {
                    setOpen(false)
                    const next = option === DEFAULT_VALUE ? null : option
                    if (next !== value) onChange(next)
                }}
                placeholder={title}
            />
        </PickerPopover>
    )
})
