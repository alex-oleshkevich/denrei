import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"

const WIKI_VALUE = "__wiki"

export type MoveToPickerProps = PickerBaseProps & {
    homes: readonly { project_id: string | null; label: string }[]
    value: string | null
    onChange: (project_id: string | null) => void
}

export const MoveToPicker = memo(function MoveToPicker({
    homes,
    value,
    onChange,
    children,
    open,
    onOpenChange,
    hotkey,
    align,
    restoreFocus,
    side,
}: MoveToPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => homes.map((home) => ({ value: home.project_id ?? WIKI_VALUE, label: home.label })),
        [homes],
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
                isSelected={(option) => option === (value ?? WIKI_VALUE)}
                onSelect={(option) => {
                    setOpen(false)
                    const next = option === WIKI_VALUE ? null : option
                    if (next !== value) onChange(next)
                }}
                placeholder="Move to…"
                hotkey={hotkey}
                emptyText="No homes found"
            />
        </PickerPopover>
    )
})
