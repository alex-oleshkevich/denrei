import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo } from "react"
import { issueKey } from "./issue-format"
import type { IssueData } from "./issues-data"

const NONE = "__none"

export type IssuePickerProps = Omit<PickerBaseProps, "title"> & {
    projectKey: string
    issues: readonly IssueData[]
    excludedIds: readonly string[]
    placeholder: string
    noneLabel?: string
    selectedId?: string | null
    onSelect: (issue_id: string | null) => void
}

export const IssuePicker = memo(function IssuePicker({
    projectKey,
    issues,
    excludedIds,
    placeholder,
    noneLabel,
    selectedId,
    onSelect,
    children,
    open,
    onOpenChange,
    align,
    side,
}: IssuePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const options = useMemo<PickerOption[]>(
        () => [
            ...(noneLabel ? [{ value: NONE, label: noneLabel, hideOnSearch: true }] : []),
            ...issues
                .filter((issue) => !excludedIds.includes(issue.issue_id))
                .map((issue) => ({
                    value: issue.issue_id,
                    label: `${issueKey({ key: projectKey }, issue)} ${issue.title}`,
                })),
        ],
        [issues, excludedIds, projectKey, noneLabel],
    )
    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            side={side}
            title="Parent"
            className="w-[360px]"
        >
            <PickerList
                options={options}
                isSelected={(value) => value === selectedId}
                onSelect={(issue_id) => {
                    setOpen(false)
                    onSelect(issue_id === NONE ? null : issue_id)
                }}
                placeholder={placeholder}
                emptyText="No issues found"
            />
        </PickerPopover>
    )
})
