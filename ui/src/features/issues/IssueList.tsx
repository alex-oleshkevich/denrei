import { EmptyState } from "@denrei/kit/components/app/chrome"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Link } from "@tanstack/react-router"
import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual"
import { CircleDot, Plus, TriangleAlert } from "lucide-react"
import { type CSSProperties, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
    type CommandContext,
    commandActions,
    commandIdsOf,
    type IssuePickerKind,
    usePageCommandContext,
} from "@/commands"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import type { EpicData } from "./epics-data"
import { groupDisplayOf } from "./group-display"
import { IssueProperties } from "./IssueProperties"
import { IssueRow, type WrapProperty } from "./IssueRow"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"
import { groupIssues, type IssueGroup } from "./issue-groups"
import type { IssueChange, IssueData, StatusData } from "./issues-data"
import { labelMap, labelsOf, type WorkspaceLabel } from "./labels-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"
import type { IssueViewSearch } from "./view-search"

const BAND_GAP_PX = 4
const BAND_ESTIMATE_PX = 36
const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 8
const LIST_PICKERS: readonly IssuePickerKind[] = [
    "status",
    "priority",
    "type",
    "assignee",
    "delegate",
    "reporter",
    "labels",
    "parent",
    "epic",
]
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

type ListItem =
    | { type: "band"; group: IssueGroup; collapsed: boolean }
    | { type: "row"; group_id: string; issue: IssueData }

const NO_COLLAPSED: ReadonlySet<string> = new Set()
const NO_SEARCH: IssueViewSearch = {}

const itemStyles = new Map<number, CSSProperties>()
function positionStyle(top: number): CSSProperties {
    let style = itemStyles.get(top)
    if (!style) {
        style = { position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${top}px)` }
        itemStyles.set(top, style)
    }
    return style
}
const stickyStyle: CSSProperties = { zIndex: 20 }

export type IssueListProps = {
    workspace: string
    projectKey: string
    issues: readonly IssueData[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    agents: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    epics: readonly EpicData[]
    search?: IssueViewSearch
    isLoading?: boolean
    error?: string
    onChange: (issueId: string, change: IssueChange) => void
    onOpen: (issue: IssueData) => void
    onPeek: (issue: IssueData) => void
    onDelete?: (issue: IssueData) => void
    onCursorMove?: (issue: IssueData) => void
    empty?: ReactNode
    onCreate?: (statusId?: string) => void
}

export function IssueList({
    workspace,
    projectKey,
    issues,
    statuses,
    people,
    assignable,
    agents,
    labels,
    epics,
    search = NO_SEARCH,
    isLoading,
    error,
    onChange,
    onOpen,
    onPeek,
    onDelete,
    onCursorMove,
    empty,
    onCreate,
}: IssueListProps) {
    const [collapsed, setCollapsed] = useState(NO_COLLAPSED)

    const { groupBy = "status", orderBy, completed, hide } = search
    const labelIds = useMemo(
        () => labels.filter((label) => !label.archived_at).map((label) => label.label_id),
        [labels],
    )
    const epicIds = useMemo(() => epics.map((epic) => epic.epic_id), [epics])
    const groups = useMemo(
        () =>
            groupIssues(
                issues,
                statuses,
                people.map((person) => person.id),
                { groupBy, orderBy, completed, labelIds, epicIds },
            ),
        [issues, statuses, people, groupBy, orderBy, completed, labelIds, epicIds],
    )
    const items = useMemo(
        () =>
            groups.flatMap<ListItem>((group) => {
                const rows = group.issues.map((issue): ListItem => ({ type: "row", group_id: group.group_id, issue }))
                if (groupBy === "none") return rows
                const isCollapsed = collapsed.has(group.group_id)
                return [{ type: "band", group, collapsed: isCollapsed }, ...(isCollapsed ? [] : rows)]
            }),
        [groups, groupBy, collapsed],
    )

    const rowIssues = useMemo(() => items.flatMap((item) => (item.type === "row" ? [item.issue] : [])), [items])
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])

    const scrollRef = useRef<HTMLDivElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const activeBand = useRef(-1)
    const rangeExtractor = useCallback(
        (range: Range) => {
            activeBand.current = bandIndexes.filter((index) => range.startIndex >= index).at(-1) ?? -1
            const indexes = defaultRangeExtractor(range)
            if (activeBand.current < 0 || indexes.includes(activeBand.current)) return indexes
            return [activeBand.current, ...indexes]
        },
        [bandIndexes],
    )
    const lastRowHeight = useRef(ROW_ESTIMATE_PX)
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (index) =>
            items[index]?.type === "band" ? BAND_ESTIMATE_PX + (index === 0 ? 0 : BAND_GAP_PX) : lastRowHeight.current,
        measureElement: (element) => {
            const height = element.getBoundingClientRect().height
            if (height > 0 && element.hasAttribute("data-list-row")) lastRowHeight.current = height
            return height
        },
        getItemKey: (index) => {
            const item = items[index]
            return item?.type === "band"
                ? `band:${item.group.group_id}`
                : item
                  ? `${item.group_id}:${item.issue.issue_id}`
                  : index
        },
        rangeExtractor,
        overscan: OVERSCAN_ROWS,
    })

    const [cursorId, setCursorId] = useState<string>()
    const cursorIndex = rowIssues.findIndex((issue) => issue.issue_id === cursorId)
    const focused = cursorIndex < 0 ? undefined : rowIssues[cursorIndex]
    const [keyPicker, setKeyPicker] = useState<{ issueId: string; kind: IssuePickerKind }>()
    const keyPickerIssue = keyPicker && issues.find((issue) => issue.issue_id === keyPicker.issueId)
    const onDeleteRef = useRef(onDelete)
    useLayoutEffect(() => {
        onDeleteRef.current = onDelete
    })

    const moveCursor = (delta: 1 | -1) => {
        if (rowIssues.length === 0) return
        const fallback = delta > 0 ? 0 : rowIssues.length - 1
        const next =
            rowIssues[cursorIndex < 0 ? fallback : Math.max(0, Math.min(rowIssues.length - 1, cursorIndex + delta))]
        if (!next) return
        setCursorId(next.issue_id)
        onCursorMove?.(next)
        const at = items.findIndex((item) => item.type === "row" && item.issue.issue_id === next.issue_id)
        virtualizer.scrollToIndex(at, { align: "auto" })
    }
    const rowContext = useCallback(
        (issue: IssueData) =>
            issueCommandContext({
                issue,
                key: issueKey({ key: projectKey }, issue),
                pickers: LIST_PICKERS,
                openPicker: (kind) => {
                    if (document.activeElement === document.body) listRef.current?.focus({ preventScroll: true })
                    setKeyPicker({ issueId: issue.issue_id, kind })
                },
                onDelete: onDeleteRef.current && (() => onDeleteRef.current?.(issue)),
            }),
        [projectKey],
    )
    const getActions = useCallback(
        (issue: IssueData) => commandActions(commandIdsOf("issue"), { workspace, issue: rowContext(issue) }),
        [workspace, rowContext],
    )
    usePageCommandContext({
        issueList: {
            moveCursor,
            openFocused: () => focused && onOpen(focused),
            peekFocused: () => focused && onPeek(focused),
        },
    })

    const onRowHover = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setCursorId(event.currentTarget.dataset.issueId)
    }, [])
    const toggleGroup = useCallback((groupId: string) => {
        setCollapsed((previous) => {
            const next = new Set(previous)
            if (!next.delete(groupId)) next.add(groupId)
            return next
        })
    }, [])
    const setAllCollapsed = useCallback(
        (collapse: boolean) => setCollapsed(collapse ? new Set(groups.map((group) => group.group_id)) : NO_COLLAPSED),
        [groups],
    )

    const statusById = useMemo(() => new Map(statuses.map((status) => [status.status_id, status])), [statuses])
    const statusOptions = useMemo(() => statuses.map((status) => ({ ...status, id: status.status_id })), [statuses])
    const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])
    const labelById = useMemo(() => labelMap(labels), [labels])
    const epicById = useMemo(() => new Map(epics.map((epic) => [epic.epic_id, epic])), [epics])
    const groupDisplay = (groupId: string) =>
        groupDisplayOf(groupBy, statusById, peopleById, groupId, labelById, epicById)

    if (error) return <IssueListError message={error} />
    if (isLoading) return <IssueListLoading />
    if (items.length === 0) {
        return (
            empty ?? (
                <EmptyState
                    icon={<CircleDot />}
                    title="No issues yet"
                    description="Create the first issue for this project."
                    action={
                        onCreate && (
                            <Button onClick={() => onCreate()}>
                                <Plus /> New issue
                            </Button>
                        )
                    }
                />
            )
        )
    }

    return (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4">
            <List
                ref={listRef}
                tabIndex={-1}
                aria-label="Issues"
                className="relative w-full outline-none"
                style={{ height: virtualizer.getTotalSize() }}
            >
                {virtualizer.getVirtualItems().map((virtualItem) => {
                    const item = items[virtualItem.index]
                    if (!item) return null
                    if (item.type === "band") {
                        const isSticky = virtualItem.index === activeBand.current
                        const gap = virtualItem.index === 0 ? 0 : BAND_GAP_PX
                        const { group_id } = item.group
                        return (
                            <GroupBand
                                key={virtualItem.key}
                                style={isSticky ? stickyStyle : positionStyle(virtualItem.start + gap)}
                                icon={groupDisplay(group_id).icon}
                                label={groupDisplay(group_id).label}
                                collapsed={item.collapsed}
                                onToggle={() => toggleGroup(group_id)}
                                onToggleAll={setAllCollapsed}
                                actions={
                                    onCreate &&
                                    groupBy === "status" && (
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`New issue in ${groupDisplay(group_id).label}`}
                                            onClick={() => onCreate(group_id)}
                                        >
                                            <Plus />
                                        </Button>
                                    )
                                }
                            />
                        )
                    }
                    const { issue } = item
                    return (
                        <ConnectedRow
                            key={virtualItem.key}
                            ref={virtualizer.measureElement}
                            data-index={virtualItem.index}
                            data-issue-id={issue.issue_id}
                            style={positionStyle(virtualItem.start)}
                            onMouseEnter={onRowHover}
                            workspace={workspace}
                            projectKey={projectKey}
                            issue={issue}
                            status={statusById.get(issue.status_id)}
                            statusOptions={statusOptions}
                            assignable={assignable}
                            assignee={issue.assignee_id ? peopleById.get(issue.assignee_id) : undefined}
                            delegate={issue.delegate_id ? peopleById.get(issue.delegate_id) : undefined}
                            labelById={labelById}
                            hide={hide}
                            focused={issue.issue_id === focused?.issue_id}
                            onChange={onChange}
                            getActions={getActions}
                        />
                    )
                })}
            </List>
            {focused && <FocusedIssueCommands context={rowContext(focused)} />}
            {keyPicker && keyPickerIssue && (
                <div hidden>
                    <IssueProperties
                        workspace={workspace}
                        issue={keyPickerIssue}
                        projectKey={projectKey}
                        issues={issues}
                        epics={epics}
                        statuses={statuses}
                        people={people}
                        assignable={assignable}
                        agents={agents}
                        labels={labels}
                        onChange={(change) => onChange(keyPickerIssue.issue_id, change)}
                        open={keyPicker.kind}
                        onOpenChange={() => (next) => {
                            if (!next) setKeyPicker(undefined)
                        }}
                    />
                </div>
            )}
        </div>
    )
}

function FocusedIssueCommands({ context }: { context: NonNullable<CommandContext["issue"]> }) {
    usePageCommandContext({ issue: context })
    return null
}

type ConnectedRowProps = {
    ref?: React.Ref<HTMLDivElement>
    workspace: string
    projectKey: string
    issue: IssueData
    status: StatusData | undefined
    statusOptions: readonly (StatusData & { id: string })[]
    assignable: readonly PersonOption[]
    assignee: PersonOption | undefined
    delegate: PersonOption | undefined
    labelById: ReadonlyMap<string, WorkspaceLabel>
    hide: IssueViewSearch["hide"]
    focused: boolean
    onChange: IssueListProps["onChange"]
    getActions: (issue: IssueData) => readonly RowMenuAction[]
} & Omit<React.ComponentProps<"div">, "children" | "title" | "onChange">

function ConnectedRowView({
    workspace,
    projectKey,
    issue,
    status,
    statusOptions,
    assignable,
    assignee,
    delegate,
    labelById,
    hide,
    focused,
    onChange,
    getActions,
    ...rest
}: ConnectedRowProps) {
    const key = issueKey({ key: projectKey }, issue)
    const link = useMemo(() => <Link to="/$workspace/issue/$key" params={{ workspace, key }} />, [workspace, key])
    const { issue_id, status_id, priority, assignee_id, label_ids } = issue
    const labels = useMemo(() => labelsOf(label_ids, labelById), [label_ids, labelById])
    const wrapProperty = useCallback<WrapProperty>(
        (property, trigger): ReactNode => {
            if (property === "status") {
                return (
                    <StatusPicker
                        value={status_id}
                        statuses={statusOptions}
                        onChange={(id) => onChange(issue_id, { status_id: id })}
                    >
                        {trigger}
                    </StatusPicker>
                )
            }
            if (property === "priority") {
                return (
                    <PriorityPicker value={priority} onChange={(next) => onChange(issue_id, { priority: next })}>
                        {trigger}
                    </PriorityPicker>
                )
            }
            return (
                <PersonPicker
                    value={assignee_id ?? undefined}
                    people={assignable}
                    onChange={(id) => onChange(issue_id, { assignee_id: id ?? null })}
                    align="end"
                >
                    {trigger}
                </PersonPicker>
            )
        },
        [issue_id, status_id, priority, assignee_id, statusOptions, assignable, onChange],
    )
    return (
        <IssueRow
            {...rest}
            issueKey={key}
            title={issue.title}
            type={issue.type}
            status={status}
            priority={issue.priority}
            assignee={assignee}
            delegate={delegate}
            labels={labels}
            hide={hide}
            updated={compactAgo(issue.updated_at)}
            link={link}
            wrapProperty={wrapProperty}
            focused={focused}
        />
    )
}

const ConnectedRow = withContextMenu(ConnectedRowView, ({ issue, getActions }) => getActions(issue))

export function IssueListError({ message }: { message: string }) {
    return (
        <div role="alert" className="flex flex-1">
            <EmptyState icon={<TriangleAlert />} title="Could not load issues" description={message} />
        </div>
    )
}

export function IssueListLoading() {
    return (
        <div className="flex flex-col" role="status" aria-label="Loading issues">
            {LOADING_ROW_KEYS.map((rowKey) => (
                <div key={rowKey} className="flex h-row items-center gap-3 px-4">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 flex-1" />
                </div>
            ))}
        </div>
    )
}
