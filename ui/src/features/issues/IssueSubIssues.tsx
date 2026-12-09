import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { List } from "@denrei/kit/components/app/list"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { CornerDownRight, Paperclip, Plus } from "lucide-react"
import { memo, useCallback, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { compactAgo } from "@/lib/dates"
import { IssueRow, type WrapProperty } from "./IssueRow"
import { issueKey } from "./issue-format"
import type { IssueChange, IssueData, StatusCategory, StatusData } from "./issues-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"

const TITLE_MAX_LENGTH = 255
const CLOSED_CATEGORIES: readonly StatusCategory[] = ["completed", "canceled"]

export type IssueSubIssuesProps = {
    workspace: string
    projectKey: string
    subIssues: readonly IssueData[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    onChange: (issueId: string, change: IssueChange) => void
    onCreate: (title: string) => void
    onAttach: () => void
}

type SubIssueRowProps = {
    workspace: string
    projectKey: string
    issue: IssueData
    status: StatusData | undefined
    statusOptions: readonly (StatusData & { id: string })[]
    assignable: readonly PersonOption[]
    assignee: PersonOption | undefined
    onChange: IssueSubIssuesProps["onChange"]
}

const SubIssueRow = memo(function SubIssueRow({
    workspace,
    projectKey,
    issue,
    status,
    statusOptions,
    assignable,
    assignee,
    onChange,
}: SubIssueRowProps) {
    const key = issueKey({ key: projectKey }, issue)
    const link = useMemo(() => <Link to="/$workspace/issue/$key" params={{ workspace, key }} />, [workspace, key])
    const { issue_id, status_id, priority, assignee_id } = issue
    const wrapProperty = useCallback<WrapProperty>(
        (property, trigger) => {
            if (property === "status")
                return (
                    <StatusPicker
                        value={status_id}
                        statuses={statusOptions}
                        hotkey=""
                        onChange={(next) => onChange(issue_id, { status_id: next })}
                    >
                        {trigger}
                    </StatusPicker>
                )
            if (property === "priority")
                return (
                    <PriorityPicker
                        value={priority}
                        hotkey=""
                        onChange={(next) => onChange(issue_id, { priority: next })}
                    >
                        {trigger}
                    </PriorityPicker>
                )
            return (
                <PersonPicker
                    value={assignee_id ?? undefined}
                    people={assignable}
                    hotkey=""
                    align="end"
                    onChange={(id) => onChange(issue_id, { assignee_id: id ?? null })}
                >
                    {trigger}
                </PersonPicker>
            )
        },
        [issue_id, status_id, priority, assignee_id, statusOptions, assignable, onChange],
    )

    return (
        <IssueRow
            className="-ml-4"
            issueKey={key}
            title={issue.title}
            type={issue.type}
            status={status}
            priority={priority}
            assignee={assignee}
            updated={compactAgo(issue.updated_at)}
            link={link}
            wrapProperty={wrapProperty}
            actions={
                <RowMenu
                    label="Sub-issue actions"
                    getActions={() => [
                        {
                            id: "remove",
                            label: "Remove from parent",
                            onSelect: () => onChange(issue_id, { parent_id: null }),
                        },
                    ]}
                />
            }
        />
    )
})

type SubIssueAddProps = { onSubmit: (title: string) => void; onClose: (restoreFocus: boolean) => void }

function SubIssueAdd({ onSubmit, onClose }: SubIssueAddProps) {
    const [title, setTitle] = useState("")

    return (
        <div className="-ml-4 flex h-row items-center gap-3 px-4">
            <CornerDownRight aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
            <input
                // biome-ignore lint/a11y/noAutofocus: the field appears on request
                autoFocus
                value={title}
                maxLength={TITLE_MAX_LENGTH}
                aria-label="Sub-issue title"
                placeholder="Sub-issue title, Enter to add"
                onChange={(event) => setTitle(event.target.value)}
                onBlur={() => !title.trim() && onClose(false)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.stopPropagation()
                        onClose(true)
                    }
                    if (event.key === "Enter" && title.trim()) {
                        event.preventDefault()
                        onSubmit(title.trim())
                        setTitle("")
                    }
                }}
                className="min-w-0 flex-1 bg-transparent text-fg-primary text-ui outline-none placeholder:text-fg-quaternary"
            />
        </div>
    )
}

function AttachButton({ onAttach }: Pick<IssueSubIssuesProps, "onAttach">) {
    return (
        <Button variant="ghost" size="icon-sm" aria-label="Add reference" onClick={onAttach}>
            <Paperclip />
        </Button>
    )
}

export const IssueSubIssues = memo(function IssueSubIssues({
    workspace,
    projectKey,
    subIssues,
    statuses,
    people,
    assignable,
    onChange,
    onCreate,
    onAttach,
}: IssueSubIssuesProps) {
    const [isAdding, setAdding] = useState(false)
    const addButton = useRef<HTMLButtonElement>(null)
    const statusOptions = useMemo(() => statuses.map((status) => ({ ...status, id: status.status_id })), [statuses])
    const close = (restoreFocus: boolean) => {
        flushSync(() => setAdding(false))
        if (restoreFocus) addButton.current?.focus()
    }

    if (!subIssues.length && !isAdding)
        return (
            <div className="mt-6 flex items-center gap-1 self-start">
                <Button ref={addButton} variant="ghost" size="sm" onClick={() => setAdding(true)}>
                    <Plus /> Add sub-issues
                </Button>
                <AttachButton onAttach={onAttach} />
            </div>
        )

    const closedCount = subIssues.filter((issue) => {
        const status = statuses.find((candidate) => candidate.status_id === issue.status_id)
        return status && CLOSED_CATEGORIES.includes(status.category)
    }).length

    return (
        <div className="mt-6">
            <CollapsibleSection
                title="Sub-issues"
                storageKey="denrei.issue.sub-issues"
                forceOpen={isAdding}
                progress={subIssues.length ? { value: closedCount, max: subIssues.length } : undefined}
                actions={
                    <>
                        <AttachButton onAttach={onAttach} />
                        <Button
                            ref={addButton}
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Add sub-issues"
                            onClick={() => setAdding(true)}
                        >
                            <Plus />
                        </Button>
                    </>
                }
            >
                <List aria-label="Sub-issues">
                    {subIssues.map((issue) => (
                        <SubIssueRow
                            key={issue.issue_id}
                            workspace={workspace}
                            projectKey={projectKey}
                            issue={issue}
                            status={statuses.find((status) => status.status_id === issue.status_id)}
                            statusOptions={statusOptions}
                            assignable={assignable}
                            assignee={people.find((person) => person.id === issue.assignee_id)}
                            onChange={onChange}
                        />
                    ))}
                </List>
                {isAdding && <SubIssueAdd onSubmit={onCreate} onClose={close} />}
            </CollapsibleSection>
        </div>
    )
})
