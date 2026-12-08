import { memo, useMemo } from "react"
import { Person, type PersonData } from "../people"
import { type AgentState, PresenceLabel } from "../presence"
import { type PickerBaseProps, PickerList, type PickerOption, PickerPopover, usePickerOpen } from "./PickerList"

const NONE = "__none"

export type PersonOption = PersonData & { id: string; email?: string; state?: AgentState }

export type PersonPickerProps = PickerBaseProps & {
    people: readonly PersonOption[]
    value: string | undefined
    onChange: (personId: string | undefined) => void
    placeholder?: string
    noneLabel?: string | null
}

export const PersonPicker = memo(function PersonPicker({
    people,
    value,
    onChange,
    placeholder = "Assign to…",
    noneLabel = "No assignee",
    children,
    open,
    onOpenChange,
    hotkey = "A",
    align,
    restoreFocus,
    side,
}: PersonPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => [
            ...(noneLabel ? [{ value: NONE, label: noneLabel, icon: <Person size={16} />, shortcut: "0" }] : []),
            ...people.map((person) => ({
                value: person.id,
                label: person.name,
                keywords: person.email ? [person.email] : undefined,
                icon: <Person person={person} size={16} />,
                meta: person.state && <PresenceLabel state={person.state} />,
            })),
        ],
        [people, noneLabel],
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
                isSelected={(option) => (option === NONE ? value === undefined : option === value)}
                onSelect={(option) => {
                    setOpen(false)
                    const next = option === NONE ? undefined : option
                    if (next !== value) onChange(next)
                }}
                placeholder={placeholder}
                hotkey={hotkey}
                emptyText="No people found"
            />
        </PickerPopover>
    )
})
