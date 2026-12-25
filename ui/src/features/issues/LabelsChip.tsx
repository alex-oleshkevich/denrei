import { type LabelOption, LabelPicker } from "@denrei/kit/components/app/pickers"
import { Chip, type LabelData, LabelPill } from "@denrei/kit/components/app/pills"
import { Tag } from "lucide-react"
import { useCreateLabel } from "./labels-data"

export type LabelsChipProps = {
    workspace?: string
    labels: readonly LabelOption[]
    picked: readonly LabelData[]
    onChange: (label_ids: string[]) => void
    open?: boolean
    onOpenChange?: (open: boolean) => void
}

export function LabelsChip({ workspace, labels, picked, onChange, open, onOpenChange }: LabelsChipProps) {
    const label_ids = picked.map((label) => label.label_id)
    return (
        <LabelPicker
            value={label_ids}
            labels={labels}
            onChange={onChange}
            onCreate={useCreateLabel(workspace, labels, label_ids, onChange)}
            open={open}
            onOpenChange={onOpenChange}
            title="Labels"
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
