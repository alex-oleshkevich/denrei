import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { HueDot } from "@denrei/kit/components/app/pills"
import { memo, useMemo } from "react"
import { EPIC_STATE_LABEL, EPIC_STATES } from "./epic-icons"
import type { EpicData } from "./epics-data"

const NO_EPIC = "__none"

export type EpicPickerProps = PickerBaseProps & {
    value: string | null
    epics: readonly EpicData[]
    onChange: (epic_id: string | null) => void
}

export const EpicPicker = memo(function EpicPicker({
    value,
    epics,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    side,
    restoreFocus,
}: EpicPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => [
            { value: NO_EPIC, label: "No epic" },
            ...[...epics]
                .sort((a, b) => EPIC_STATES.indexOf(a.state) - EPIC_STATES.indexOf(b.state))
                .map((epic) => ({
                    value: epic.epic_id,
                    label: epic.title,
                    group: EPIC_STATE_LABEL[epic.state],
                    icon: <HueDot hue={epic.hue} />,
                })),
        ],
        [epics],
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
                isSelected={(id) => (id === NO_EPIC ? value === null : id === value)}
                onSelect={(id) => {
                    setOpen(false)
                    const next = id === NO_EPIC ? null : id
                    if (next !== value) onChange(next)
                }}
                placeholder="Add to epic…"
                hotkey={hotkey}
                emptyText="No epics found"
            />
        </PickerPopover>
    )
})
