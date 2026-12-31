import type { AgentChange } from "@denrei/kit/components/app/agent-change"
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
    /** What an agent just changed on the issue. */
    change?: AgentChange
}

export function LabelsChip({ workspace, labels, picked, onChange, open, onOpenChange, change }: LabelsChipProps) {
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
                    change={change}
                    changeValue={label_ids.join()}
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
                <Chip
                    icon={<Tag className="text-fg-tertiary" />}
                    label="Labels"
                    change={change}
                    changeValue={label_ids.join()}
                />
            )}
        </LabelPicker>
    )
}
