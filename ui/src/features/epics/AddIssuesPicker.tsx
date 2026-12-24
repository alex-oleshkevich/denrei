import {
    type PickerBaseProps,
    PickerList,
    type PickerOption,
    PickerPopover,
    usePickerOpen,
} from "@denrei/kit/components/app/pickers"
import { memo, useMemo, useState } from "react"
import { type EpicData, type IssueData, issueKey } from "@/features/issues"

const MAX_OFFERED_ISSUES = 20
const SEARCH_MAX_LENGTH = 100

export type AddIssuesPickerProps = Pick<PickerBaseProps, "children" | "align" | "open" | "onOpenChange" | "title"> & {
    projectKey: string
    epic_id: string
    issues: readonly IssueData[]
    epics: readonly EpicData[]
    onChange: (issue_id: string, epic_id: string | null) => void
}

export const AddIssuesPicker = memo(function AddIssuesPicker({
    projectKey,
    epic_id,
    issues,
    epics,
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
    const options = useMemo<PickerOption[]>(() => {
        const needle = search.trim().toLowerCase()
        return offered
            .map((issue) => ({ issue, label: `${issueKey({ key: projectKey }, issue)} ${issue.title}` }))
            .filter(({ label }) => label.toLowerCase().includes(needle))
            .slice(0, MAX_OFFERED_ISSUES)
            .map(({ issue, label }) => {
                const title = epics.find((epic) => epic.epic_id === issue.epic_id)?.title
                return {
                    value: issue.issue_id,
                    label,
                    meta: title && <span className="max-w-28 truncate">{title}</span>,
                }
            })
    }, [offered, search, projectKey, epics])
    const picked = useMemo(
        () => new Set(issues.filter((issue) => issue.epic_id === epic_id).map((issue) => issue.issue_id)),
        [issues, epic_id],
    )
    const [wasOpen, setWasOpen] = useState(false)
    if (isOpen !== wasOpen) {
        setWasOpen(isOpen)
        if (isOpen) setOffered(issues.filter((issue) => issue.epic_id !== epic_id).sort((a, b) => b.number - a.number))
        else setSearch("")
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
                    onSelect={(issue_id) =>
                        onChange(
                            issue_id,
                            picked.has(issue_id)
                                ? (offered.find((issue) => issue.issue_id === issue_id)?.epic_id ?? null)
                                : epic_id,
                        )
                    }
                    placeholder="Add issues…"
                    emptyText={offered.length ? "No issues found" : "No other issues in this project"}
                    maxLength={SEARCH_MAX_LENGTH}
                    shouldFilter={false}
                />
            </div>
        </PickerPopover>
    )
})
