import { Person } from "@denrei/kit/components/app/people"
import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers/PickerList"
import { Chip } from "@denrei/kit/components/app/pills"
import { Tooltip, TooltipContent, TooltipTrigger } from "@denrei/kit/components/ui/tooltip"
import { cn } from "@denrei/kit/lib/utils"
import { ChevronDown } from "lucide-react"
import { memo, type ReactNode, useMemo, useState } from "react"
import { agentPerson } from "./agent-person"
import type { AgentChoice, Choice } from "./sessions-data"

const DEFAULT_VALUE = "__default"

export type ChoiceChipProps = {
    title: string
    defaultLabel: string | null
    choices: readonly Choice[]
    value: string | null
    disabled?: boolean
    disabledReason?: string
    mark?: ReactNode
    className?: string
    open?: boolean
    onOpenChange?: (open: boolean) => void
    onChange: (next: string | null) => void
}

export const ChoiceChip = memo(function ChoiceChip({
    title,
    defaultLabel,
    choices,
    value,
    disabled,
    disabledReason,
    mark,
    className,
    open: openProp,
    onOpenChange,
    onChange,
}: ChoiceChipProps) {
    const [ownOpen, setOwnOpen] = useState(false)
    const open = openProp ?? ownOpen
    const setOpen = onOpenChange ?? setOwnOpen
    const label = choices.find((choice) => choice.id === value)?.name ?? value ?? title
    const options = useMemo<PickerOption[]>(
        () => [
            ...(defaultLabel === null ? [] : [{ value: DEFAULT_VALUE, label: defaultLabel }]),
            ...choices.map((choice) => ({ value: choice.id, label: choice.name })),
        ],
        [choices, defaultLabel],
    )

    const chip = (
        <PickerPopover
            open={open}
            onOpenChange={setOpen}
            side="top"
            title={title}
            trigger={
                <Chip
                    title={title}
                    disabled={disabled}
                    aria-description={disabled ? disabledReason : undefined}
                    label={
                        <>
                            <span className="sr-only">{title}: </span>
                            {mark ? (
                                <span className="flex min-w-0 items-center gap-1.5">
                                    {mark}
                                    <span className="min-w-0 truncate">{label}</span>
                                </span>
                            ) : (
                                label
                            )}
                        </>
                    }
                    icon={<ChevronDown />}
                    iconClassName="@max-sm/panel:hidden"
                    className={cn("shrink-0 flex-row-reverse max-md:min-h-touch", className)}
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

    if (!disabled || !disabledReason) return chip

    return (
        <Tooltip>
            <TooltipTrigger render={<span className="inline-flex shrink-0" />}>{chip}</TooltipTrigger>
            <TooltipContent>{disabledReason}</TooltipContent>
        </Tooltip>
    )
})

export type AgentChipProps = {
    agents: readonly AgentChoice[]
    value: string
    onChange: (agentId: string) => void
}

export const AgentChip = memo(function AgentChip({ agents, value, onChange }: AgentChipProps) {
    const choices = useMemo(() => agents.map((agent) => ({ id: agent.user_id, name: agent.name })), [agents])
    const selected = choices.find((choice) => choice.id === value)

    return (
        <ChoiceChip
            title="Agent"
            defaultLabel={null}
            choices={choices}
            value={value}
            className="min-w-20 shrink"
            mark={
                selected && (
                    <span aria-hidden className="flex @max-sm/panel:hidden">
                        <Person person={agentPerson(selected.id, selected.name)} size={16} />
                    </span>
                )
            }
            onChange={(next) => next && onChange(next)}
        />
    )
})
