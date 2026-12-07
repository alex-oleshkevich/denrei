import { type LabelOption, LabelPicker } from "@denrei/kit/components/app/pickers"
import { Chip, type LabelData, LabelPill } from "@denrei/kit/components/app/pills"
import { Tag } from "lucide-react"

export type LabelsChipProps = {
    labels: readonly LabelOption[]
    picked: readonly LabelData[]
    onChange: (label_ids: string[]) => void
    open?: boolean
    onOpenChange?: (open: boolean) => void
}

export function LabelsChip({ labels, picked, onChange, open, onOpenChange }: LabelsChipProps) {
    return (
        <LabelPicker
            value={picked.map((label) => label.label_id)}
            labels={labels}
            onChange={onChange}
            open={open}
            onOpenChange={onOpenChange}
        >
            {picked.length > 0 ? (
                <Chip
                    className="pl-1"
                    label={
                        <span className="flex items-center">
                            {picked.map((label) => (
                                <LabelPill
                                    key={label.label_id}
                                    name={label.name}
                                    hue={label.hue}
                                    className="border-0 bg-transparent px-1"
                                />
                            ))}
                        </span>
                    }
                />
            ) : (
                <Chip icon={<Tag className="text-fg-tertiary" />} label="Labels" />
            )}
        </LabelPicker>
    )
}
