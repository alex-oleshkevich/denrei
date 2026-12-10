import { Person } from "@denrei/kit/components/app/people"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers/PersonPicker"
import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers/PickerList"
import { Chip } from "@denrei/kit/components/app/pills"
import { ChevronDown } from "lucide-react"
import { memo, useMemo, useState } from "react"
import type { AgentChoice, Choice } from "./sessions-data"

const DEFAULT_VALUE = "__default"

export type SessionChipsValue = { agent_id: string; model: string | null; effort: string | null }
export type SessionChipsProps = {
    agents: readonly AgentChoice[]
    value: SessionChipsValue
    onChange: (next: SessionChipsValue) => void
}

type ChoiceChipProps = {
    title: string
    defaultLabel: string
    choices: readonly Choice[]
    value: string | null
    disabled: boolean
    onChange: (next: string | null) => void
}

function ChoiceChip({ title, defaultLabel, choices, value, disabled, onChange }: ChoiceChipProps) {
    const [open, setOpen] = useState(false)
    const options = useMemo<PickerOption[]>(
        () => [
            { value: DEFAULT_VALUE, label: defaultLabel },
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
                    label={choices.find((choice) => choice.id === value)?.name ?? defaultLabel}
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
}

export const SessionChips = memo(function SessionChips({ agents, value, onChange }: SessionChipsProps) {
    const people = useMemo<PersonOption[]>(
        () =>
            agents.map((agent) => ({
                id: agent.user_id,
                name: agent.name,
                hue: "indigo",
                agent: true,
                state: agent.state,
            })),
        [agents],
    )
    const agent = agents.find((candidate) => candidate.user_id === value.agent_id)
    const offline = agent?.state === "disconnected"

    const changeAgent = (agentId: string | undefined) => {
        const next = agents.find((candidate) => candidate.user_id === agentId)
        if (!next) return
        onChange({
            agent_id: next.user_id,
            model: next.models.some((model) => model.id === value.model) ? value.model : null,
            effort: next.efforts.some((effort) => effort.id === value.effort) ? value.effort : null,
        })
    }

    return (
        <>
            <PersonPicker
                people={people}
                value={value.agent_id}
                onChange={changeAgent}
                noneLabel={null}
                placeholder="Choose agent…"
                hotkey=""
                side="top"
            >
                <Chip
                    title="Agent"
                    label={agent?.name ?? "Agent"}
                    icon={agent && <Person person={{ name: agent.name, hue: "indigo", agent: true }} size={16} />}
                />
            </PersonPicker>
            <ChoiceChip
                title="Model"
                defaultLabel="Default model"
                choices={agent?.models ?? []}
                value={value.model}
                disabled={offline}
                onChange={(model) => onChange({ ...value, model })}
            />
            <ChoiceChip
                title="Effort"
                defaultLabel="Default effort"
                choices={agent?.efforts ?? []}
                value={value.effort}
                disabled={offline}
                onChange={(effort) => onChange({ ...value, effort })}
            />
        </>
    )
})
