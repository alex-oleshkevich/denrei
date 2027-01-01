import { CollapsibleSection, labeledOnPhone } from "@denrei/kit/components/app/collapsible-section"
import { List } from "@denrei/kit/components/app/list"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link } from "@tanstack/react-router"
import { CornerDownRight, Plus } from "lucide-react"
import { memo, useCallback, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { commandActions, type IssuePickerKind } from "@/commands"
import { compactAgo } from "@/lib/dates"
import { useAgentChange } from "@/lib/live"
import { IssueRow, type WrapProperty } from "./IssueRow"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"
import { CLOSED_CATEGORIES, type IssueChange, type IssueData, type StatusData, TITLE_MAX_LENGTH } from "./issues-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"

const ROW_PICKERS: readonly IssuePickerKind[] = ["status", "priority", "assignee"]
const ROW_COMMAND_IDS = ROW_PICKERS.map((kind) => `issue-${kind}`)

export type IssueSubIssuesProps = {
    workspace: string
    projectKey: string
    subIssues: readonly IssueData[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    onChange: (issueId: string, change: IssueChange) => void
    onCreate: (title: string) => void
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
    const change = useAgentChange("issues", issue_id)
    const isMobile = useIsMobile()
    const [picker, setPicker] = useState<IssuePickerKind | null>(null)
    const wrapProperty = useCallback<WrapProperty>(
        (property, trigger) => {
            const pickerProps = {
                open: picker === property,
                onOpenChange: (open: boolean) => setPicker(open ? property : null),
            }
            if (property === "status")
                return (
                    <StatusPicker
                        value={status_id}
                        statuses={statusOptions}
                        hotkey=""
                        {...pickerProps}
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
                        {...pickerProps}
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
                    title="Assignee"
                    {...pickerProps}
                    onChange={(id) => onChange(issue_id, { assignee_id: id ?? null })}
                >
                    {trigger}
                </PersonPicker>
            )
        },
        [issue_id, status_id, priority, assignee_id, statusOptions, assignable, onChange, picker],
    )

    return (
        <IssueRow
            change={change}
            changeValue={issue.updated_at}
            variant="inset"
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
                    label={`Actions for ${key} · ${issue.title}`}
                    getActions={() => [
                        ...(isMobile
                            ? commandActions(ROW_COMMAND_IDS, {
                                  issue: issueCommandContext({
                                      issue,
                                      key,
                                      pickers: ROW_PICKERS,
                                      openPicker: setPicker,
                                  }),
                              })
                            : []),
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
        <div className="-mx-3 flex h-row items-center gap-3 px-3">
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
                    if (event.key === "Enter" && !event.nativeEvent.isComposing && title.trim()) {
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

export const IssueSubIssues = memo(function IssueSubIssues({
    workspace,
    projectKey,
    subIssues,
    statuses,
    people,
    assignable,
    onChange,
    onCreate,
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
            <div className="mt-2 flex items-center gap-1 self-start max-md:-ml-3">
                <Button ref={addButton} variant="ghost" size="sm" onClick={() => setAdding(true)}>
                    <Plus /> Add sub-issues
                </Button>
            </div>
        )

    const closedCount = subIssues.filter((issue) => {
        const status = statuses.find((candidate) => candidate.status_id === issue.status_id)
        return status && CLOSED_CATEGORIES.includes(status.category)
    }).length

    return (
        <div className="mt-2">
            <CollapsibleSection
                title="Sub-issues"
                storageKey="denrei.issue.sub-issues"
                forceOpen={isAdding}
                progress={subIssues.length ? { value: closedCount, max: subIssues.length } : undefined}
                actions={
                    <Button
                        ref={addButton}
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Add sub-issues"
                        onClick={() => setAdding(true)}
                        className={labeledOnPhone}
                    >
                        <Plus />
                        <span className="md:hidden">Add</span>
                    </Button>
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
