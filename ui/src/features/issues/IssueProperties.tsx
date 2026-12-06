import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { memo, useEffect } from "react"
import { IssuePropertyPickers, ReporterPicker } from "./IssuePropertyPickers"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon, TYPE_LABELS, TypeIcon } from "./issue-icons"
import type { IssueData, StatusData } from "./issues-data"
import { type IssueChangeHandler, useIssueProperties } from "./use-issue-properties"

export type IssuePropertiesProps = {
    issue: IssueData
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    onChange: IssueChangeHandler
    onPickerOpenChange?: (isOpen: boolean) => void
}

export const IssueProperties = memo(function IssueProperties({
    issue,
    statuses,
    people,
    assignable,
    onChange,
    onPickerOpenChange,
}: IssuePropertiesProps) {
    const { open, openChange } = useIssueProperties()
    const reporter = people.find((person) => person.id === issue.reporter_id)
    useEffect(() => onPickerOpenChange?.(open !== null), [open, onPickerOpenChange])

    return (
        <>
            <PropGroup title={<span className="@max-5xl/panel:sr-only">Properties</span>}>
                <IssuePropertyPickers
                    values={issue}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    onChange={onChange}
                    open={open}
                    onOpenChange={openChange}
                    trigger={(property, { status, assignee }) => {
                        if (property === "status")
                            return <PropRow icon={<StatusIcon status={status} />}>{status?.name ?? "Status"}</PropRow>
                        if (property === "priority")
                            return (
                                <PropRow icon={<PriorityIcon priority={issue.priority} />}>
                                    {PRIORITY_LABELS[issue.priority]}
                                </PropRow>
                            )
                        if (property === "type")
                            return <PropRow icon={<TypeIcon type={issue.type} />}>{TYPE_LABELS[issue.type]}</PropRow>
                        return (
                            <PropRow icon={<Person person={assignee} size={16} />}>
                                {assignee?.name ?? <span className="text-fg-tertiary">Assign</span>}
                            </PropRow>
                        )
                    }}
                />
            </PropGroup>

            <PropGroup title="Reporter">
                <ReporterPicker
                    value={issue.reporter_id}
                    people={assignable}
                    onChange={(reporter_id) => onChange({ reporter_id })}
                    open={open === "reporter"}
                    onOpenChange={openChange("reporter")}
                >
                    <PropRow icon={<Person person={reporter} size={16} />}>{reporter?.name}</PropRow>
                </ReporterPicker>
            </PropGroup>
        </>
    )
})
