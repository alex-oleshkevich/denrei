import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo, useState } from "react"
import { issueKey } from "./issue-format"
import type { IssueData } from "./issues-data"

const MAX_OFFERED_ISSUES = 20
const SEARCH_MAX_LENGTH = 100

export type AddIssuesPickerProps = Pick<PickerBaseProps, "children" | "align" | "open" | "onOpenChange" | "title"> & {
    projectKey: string
    field: "epic_id" | "release_id"
    targetId: string
    issues: readonly IssueData[]
    getGroupTitle: (id: string) => string | undefined
    canOffer?: (issue: IssueData) => boolean
    onChange: (issue_id: string, groupId: string | null) => void
}

export const AddIssuesPicker = memo(function AddIssuesPicker({
    projectKey,
    field,
    targetId,
    issues,
    getGroupTitle,
    canOffer,
    onChange,
    children,
    align,
    open,
    onOpenChange,
    title = "Add issues",
}: AddIssuesPickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const [search, setSearch] = useState("")
    const [offered, setOffered] = useState<readonly IssueData[]>([])
    const [previousGroups, setPreviousGroups] = useState<ReadonlyMap<string, string | null>>(new Map())
    const options = useMemo<PickerOption[]>(() => {
        const needle = search.trim().toLowerCase()
        const currentIssues = new Map(issues.map((issue) => [issue.issue_id, issue]))
        return offered
            .map((issue) => ({ issue, label: `${issueKey({ key: projectKey }, issue)} ${issue.title}` }))
            .filter(({ label }) => label.toLowerCase().includes(needle))
            .slice(0, MAX_OFFERED_ISSUES)
            .map(({ issue, label }) => {
                const current = currentIssues.get(issue.issue_id) ?? issue
                const groupId = current[field]
                const title = groupId && groupId !== targetId && getGroupTitle(groupId)
                return {
                    value: issue.issue_id,
                    label,
                    meta: title && <span className="max-w-28 truncate">{title}</span>,
                    disabled: canOffer && !canOffer(current),
                }
            })
    }, [offered, issues, search, projectKey, field, targetId, getGroupTitle, canOffer])
    const picked = useMemo(
        () => new Set(issues.filter((issue) => issue[field] === targetId).map((issue) => issue.issue_id)),
        [issues, field, targetId],
    )
    const [wasOpen, setWasOpen] = useState(false)
    if (isOpen !== wasOpen) {
        setWasOpen(isOpen)
        if (isOpen) {
            setPreviousGroups(new Map())
            setOffered(
                issues
                    .filter((issue) => issue[field] !== targetId && (canOffer?.(issue) ?? true))
                    .sort((a, b) => b.number - a.number),
            )
        } else setSearch("")
    }
    const pick = (issue_id: string) => {
        if (picked.has(issue_id)) {
            const offeredIssue = offered.find((issue) => issue.issue_id === issue_id)
            onChange(
                issue_id,
                (previousGroups.has(issue_id) ? previousGroups.get(issue_id) : offeredIssue?.[field]) ?? null,
            )
            return
        }
        const groupId = issues.find((issue) => issue.issue_id === issue_id)?.[field] ?? null
        setPreviousGroups((groups) => new Map(groups).set(issue_id, groupId))
        onChange(issue_id, targetId)
    }

    return (
        <PickerPopover
            trigger={children}
            open={isOpen}
            onOpenChange={setOpen}
            align={align}
            title={title}
            className="w-[360px]"
        >
            <div
                className="flex min-h-0 flex-col"
                onInput={(event) => {
                    if (event.target instanceof HTMLInputElement) setSearch(event.target.value)
                }}
            >
                <PickerList
                    options={options}
                    isSelected={(issue_id) => picked.has(issue_id)}
                    onSelect={pick}
                    placeholder="Add issues…"
                    emptyText={offered.length ? "No issues found" : "No other issues in this project"}
                    maxLength={SEARCH_MAX_LENGTH}
                    shouldFilter={false}
                />
            </div>
        </PickerPopover>
    )
})
