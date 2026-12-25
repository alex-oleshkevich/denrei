import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { memo, type ReactElement, useMemo } from "react"
import type { IssueChange, IssueType, StatusData } from "./issues-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"
import { TypePicker } from "./TypePicker"
import type { PropertyPicker } from "./use-issue-properties"

export type IssuePropertyValues = {
    status_id?: string
    priority: number
    type?: IssueType
    assignee_id: string | null
    delegate_id?: string | null
    reporter_id?: string
}

export type IssuePropertyState = {
    status?: StatusData
    assignee?: PersonOption
    delegate?: PersonOption
    reporter?: PersonOption
}

export type IssuePropertyPickersProps = {
    values: IssuePropertyValues
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    agents?: readonly PersonOption[]
    onChange: (change: IssueChange) => void
    trigger: (property: PropertyPicker, state: IssuePropertyState) => ReactElement
    withReporter?: boolean
    only?: readonly PropertyPicker[]
    open?: PropertyPicker | null
    onOpenChange?: (picker: PropertyPicker) => (next: boolean) => void
}

export type ReporterPickerProps = {
    value?: string
    people: readonly PersonOption[]
    onChange: (reporter_id: string) => void
    open?: boolean
    onOpenChange?: (next: boolean) => void
    children: ReactElement
}

export function ReporterPicker({ value, people, onChange, ...props }: ReporterPickerProps) {
    return (
        <PersonPicker
            value={value}
            people={people}
            onChange={(reporter_id) => reporter_id && onChange(reporter_id)}
            placeholder="Change reporter…"
            title="Reporter"
            noneLabel={null}
            hotkey="R"
            {...props}
        />
    )
}

export type DelegatePickerProps = {
    value?: string
    agents: readonly PersonOption[]
    onChange: (delegate_id: string | null) => void
    open?: boolean
    onOpenChange?: (next: boolean) => void
    align?: "start" | "end"
    children: ReactElement
}

export function DelegatePicker({ value, agents, onChange, ...props }: DelegatePickerProps) {
    return (
        <PersonPicker
            value={value}
            people={agents}
            onChange={(delegate_id) => onChange(delegate_id ?? null)}
            placeholder="Change delegate…"
            title="Delegate"
            noneLabel="No agent"
            hotkey="D"
            {...props}
        />
    )
}

export const IssuePropertyPickers = memo(function IssuePropertyPickers({
    values,
    statuses,
    people,
    assignable,
    agents,
    onChange,
    trigger,
    withReporter,
    only,
    open,
    onOpenChange,
}: IssuePropertyPickersProps) {
    const statusOptions = useMemo(() => statuses.map((status) => ({ ...status, id: status.status_id })), [statuses])
    const state: IssuePropertyState = {
        status: statuses.find((status) => status.status_id === values.status_id),
        assignee: people.find((person) => person.id === values.assignee_id),
        delegate: people.find((person) => person.id === values.delegate_id),
        reporter: people.find((person) => person.id === values.reporter_id),
    }
    const control = (picker: PropertyPicker) =>
        onOpenChange ? { open: open === picker, onOpenChange: onOpenChange(picker) } : {}
    const shows = (picker: PropertyPicker) => !only || only.includes(picker)

    return (
        <>
            {shows("status") && (
                <StatusPicker
                    value={values.status_id ?? ""}
                    statuses={statusOptions}
                    onChange={(status_id) => onChange({ status_id })}
                    {...control("status")}
                >
                    {trigger("status", state)}
                </StatusPicker>
            )}
            {shows("priority") && (
                <PriorityPicker
                    value={values.priority}
                    onChange={(priority) => onChange({ priority })}
                    {...control("priority")}
                >
                    {trigger("priority", state)}
                </PriorityPicker>
            )}
            {shows("type") && (
                <TypePicker value={values.type} onChange={(type) => onChange({ type })} {...control("type")}>
                    {trigger("type", state)}
                </TypePicker>
            )}
            {shows("assignee") && (
                <PersonPicker
                    value={values.assignee_id ?? undefined}
                    people={assignable}
                    onChange={(assignee_id) => onChange({ assignee_id: assignee_id ?? null })}
                    placeholder="Change assignee…"
                    title="Assignee"
                    {...control("assignee")}
                >
                    {trigger("assignee", state)}
                </PersonPicker>
            )}
            {agents && shows("delegate") && (
                <DelegatePicker
                    value={values.delegate_id ?? undefined}
                    agents={agents}
                    onChange={(delegate_id) => onChange({ delegate_id })}
                    {...control("delegate")}
                >
                    {trigger("delegate", state)}
                </DelegatePicker>
            )}
            {withReporter && shows("reporter") && (
                <ReporterPicker
                    value={values.reporter_id}
                    people={assignable}
                    onChange={(reporter_id) => onChange({ reporter_id })}
                    {...control("reporter")}
                >
                    {trigger("reporter", state)}
                </ReporterPicker>
            )}
        </>
    )
})
