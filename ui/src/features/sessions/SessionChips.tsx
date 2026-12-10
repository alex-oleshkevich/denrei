import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { PickerList, type PickerOption, PickerPopover } from "@denrei/kit/components/app/pickers/PickerList"
import { Chip } from "@denrei/kit/components/app/pills"
import { ChevronDown } from "lucide-react"
import { memo, type ReactNode, useMemo, useState } from "react"
import type { ProjectData } from "@/features/projects"
import { agentPerson } from "./agent-person"
import type { AgentChoice, Choice, RunnerRef } from "./sessions-data"

const DEFAULT_VALUE = "__default"
const nameOf = (choice: Choice) => choice.name

export type ChoiceChipProps = {
    title: string
    defaultLabel: string | null
    choices: readonly Choice[]
    value: string | null
    disabled?: boolean
    mark?: ReactNode
    optionLabel?: (choice: Choice) => string
    onChange: (next: string | null) => void
}

export const ChoiceChip = memo(function ChoiceChip({
    title,
    defaultLabel,
    choices,
    value,
    disabled,
    mark,
    optionLabel = nameOf,
    onChange,
}: ChoiceChipProps) {
    const [open, setOpen] = useState(false)
    const label = choices.find((choice) => choice.id === value)?.name ?? defaultLabel ?? title
    const options = useMemo<PickerOption[]>(
        () => [
            ...(defaultLabel === null ? [] : [{ value: DEFAULT_VALUE, label: defaultLabel }]),
            ...choices.map((choice) => ({ value: choice.id, label: optionLabel(choice) })),
        ],
        [choices, defaultLabel, optionLabel],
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
                    label={
                        mark ? (
                            <span className="flex items-center gap-1.5">
                                {mark}
                                {label}
                            </span>
                        ) : (
                            label
                        )
                    }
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

export type ProjectChipProps = {
    projects: readonly ProjectData[]
    value: string | null
    onChange: (projectId: string | null) => void
}

export const ProjectChip = memo(function ProjectChip({ projects, value, onChange }: ProjectChipProps) {
    const choices = useMemo(
        () => projects.map((project) => ({ id: project.project_id, name: project.name })),
        [projects],
    )
    const project = projects.find((candidate) => candidate.project_id === value)

    return (
        <ChoiceChip
            title="Project"
            defaultLabel="No project"
            choices={choices}
            value={value}
            mark={project && <InitialMark name={project.name} hue={project.hue} />}
            onChange={onChange}
        />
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
            mark={
                selected && (
                    <span aria-hidden className="flex">
                        <Person person={agentPerson(selected.name)} size={16} />
                    </span>
                )
            }
            onChange={(next) => next && onChange(next)}
        />
    )
})

export type RunnerChipProps = {
    runners: readonly RunnerRef[]
    value: string | null
    onChange: (runnerId: string) => void
}

export const RunnerChip = memo(function RunnerChip({ runners, value, onChange }: RunnerChipProps) {
    const choices = useMemo(() => runners.map((runner) => ({ id: runner.runner_id, name: runner.name })), [runners])
    const offline = useMemo(
        () => new Set(runners.filter((runner) => !runner.is_online).map((runner) => runner.runner_id)),
        [runners],
    )

    return (
        <ChoiceChip
            title="Runner"
            defaultLabel={null}
            choices={choices}
            value={value}
            disabled={runners.length === 0}
            optionLabel={(choice) => (offline.has(choice.id) ? `${choice.name} · Offline` : choice.name)}
            onChange={(next) => next && onChange(next)}
        />
    )
})
