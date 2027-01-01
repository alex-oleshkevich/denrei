import { Chip } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { Check } from "lucide-react"

export type LabelFilterProps = {
    labels: readonly string[]
    selected: readonly string[]
    onToggle: (label: string) => void
    onClear: () => void
}

export function LabelFilter({ labels, selected, onToggle, onClear }: LabelFilterProps) {
    return (
        <fieldset
            aria-label="Filter by label"
            className="flex flex-wrap items-center gap-controls-1.5 px-4 max-md:px-0"
        >
            {labels.map((label) => (
                <Chip
                    key={label}
                    label={<span className="truncate">{label}</span>}
                    icon={selected.includes(label) ? <Check /> : undefined}
                    aria-pressed={selected.includes(label)}
                    title={label}
                    className="aria-pressed:bg-band aria-pressed:text-fg-primary"
                    onClick={() => onToggle(label)}
                />
            ))}
            {selected.length > 0 && (
                <Button variant="ghost" size="sm" onClick={onClear}>
                    Clear
                </Button>
            )}
        </fieldset>
    )
}
