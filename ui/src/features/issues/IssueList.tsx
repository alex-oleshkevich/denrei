import { EmptyState } from "@denrei/kit/components/app/chrome"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useHotkeys } from "@tanstack/react-hotkeys"
import { Link } from "@tanstack/react-router"
import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual"
import { CircleDot, Plus, TriangleAlert } from "lucide-react"
import { type CSSProperties, memo, type ReactNode, useCallback, useMemo, useRef, useState } from "react"
import { isOverlayOpen } from "@/commands"
import { type IssueProperty, IssueRow, type WrapProperty } from "./IssueRow"
import { issueKey, timeAgo } from "./issue-format"
import { StatusIcon } from "./issue-icons"
import { type IssueChange, type IssueData, listOrder, type StatusData } from "./issues-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"

const BAND_GAP_PX = 4
const BAND_ESTIMATE_PX = 36
const ROW_ESTIMATE_PX = 40
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 8
// The open peek registers the same keys as the list; the list ignores them while an overlay is open.
const PEEK_COEXISTS = { conflictBehavior: "allow" } as const
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

type ListItem = { type: "band"; status: StatusData; collapsed: boolean } | { type: "row"; issue: IssueData }

const NO_COLLAPSED: ReadonlySet<string> = new Set()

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
    isLoading?: boolean
    error?: string
    onChange: (issueId: string, change: IssueChange) => void
    onOpen: (issue: IssueData) => void
    onPeek: (issue: IssueData) => void
    onCreate: (statusId?: string) => void
}

export function IssueList({
    workspace,
    projectKey,
    issues,
    statuses,
    people,
    assignable,
    isLoading,
    error,
    onChange,
    onOpen,
    onPeek,
    onCreate,
}: IssueListProps) {
    const [collapsed, setCollapsed] = useState(NO_COLLAPSED)

    const items = useMemo(() => {
        const byStatus = new Map<string, IssueData[]>()
        for (const issue of listOrder(issues, statuses)) {
            const rows = byStatus.get(issue.status_id)
            if (rows) rows.push(issue)
            else byStatus.set(issue.status_id, [issue])
        }
        return statuses.flatMap<ListItem>((status) => {
            const rows = byStatus.get(status.status_id)
            if (!rows) return []
            const isCollapsed = collapsed.has(status.status_id)
            return [
                { type: "band", status, collapsed: isCollapsed },
                ...(isCollapsed ? [] : rows.map((issue): ListItem => ({ type: "row", issue }))),
            ]
        })
    }, [issues, statuses, collapsed])

    const rowIssues = useMemo(() => items.flatMap((item) => (item.type === "row" ? [item.issue] : [])), [items])
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])

    const scrollRef = useRef<HTMLDivElement>(null)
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
            return item?.type === "band" ? `band:${item.status.status_id}` : (item?.issue.issue_id ?? index)
        },
        rangeExtractor,
        overscan: OVERSCAN_ROWS,
    })

    const [cursorId, setCursorId] = useState<string>()
    const cursorIndex = rowIssues.findIndex((issue) => issue.issue_id === cursorId)
    const focused = cursorIndex < 0 ? undefined : rowIssues[cursorIndex]
    const [picker, setPicker] = useState<{ issueId: string; property?: IssueProperty; openedByHotkey: boolean }>()

    const moveCursor = (delta: number) => {
        if (rowIssues.length === 0) return
        const fallback = delta > 0 ? 0 : rowIssues.length - 1
        const next =
            rowIssues[cursorIndex < 0 ? fallback : Math.max(0, Math.min(rowIssues.length - 1, cursorIndex + delta))]
        if (!next) return
        setCursorId(next.issue_id)
        const at = items.findIndex((item) => item.type === "row" && item.issue.issue_id === next.issue_id)
        virtualizer.scrollToIndex(at, { align: "auto" })
    }
    const withFocused = (run: (issue: IssueData) => void) => () => focused && run(focused)
    const openPicker = (property: IssueProperty) =>
        withFocused((issue) => setPicker({ issueId: issue.issue_id, property, openedByHotkey: true }))
    const unlessOverlay = (run: () => void) => () => {
        if (!isOverlayOpen()) run()
    }
    useHotkeys(
        [
            { hotkey: "J", callback: unlessOverlay(() => moveCursor(1)) },
            { hotkey: "K", callback: unlessOverlay(() => moveCursor(-1)) },
            { hotkey: "Enter", callback: unlessOverlay(withFocused(onOpen)) },
            { hotkey: "Space", callback: unlessOverlay(withFocused(onPeek)) },
            { hotkey: "S", callback: unlessOverlay(openPicker("status")) },
            { hotkey: "P", callback: unlessOverlay(openPicker("priority")) },
            { hotkey: "A", callback: unlessOverlay(openPicker("assignee")) },
        ],
        PEEK_COEXISTS,
    )

    const onPickerChange = useCallback(
        (issueId: string, property: IssueProperty | undefined) =>
            setPicker((previous) => ({
                issueId,
                property,
                openedByHotkey: property === undefined && previous?.openedByHotkey === true,
            })),
        [],
    )
    const onRowHover = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        setCursorId(event.currentTarget.dataset.issueId)
    }, [])
    const toggleGroup = useCallback((statusId: string) => {
        setCollapsed((previous) => {
            const next = new Set(previous)
            if (!next.delete(statusId)) next.add(statusId)
            return next
        })
    }, [])
    const setAllCollapsed = useCallback(
        (collapse: boolean) =>
            setCollapsed(collapse ? new Set(statuses.map((status) => status.status_id)) : NO_COLLAPSED),
        [statuses],
    )

    const statusById = useMemo(() => new Map(statuses.map((status) => [status.status_id, status])), [statuses])
    const statusOptions = useMemo(() => statuses.map((status) => ({ ...status, id: status.status_id })), [statuses])
    const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people])

    if (error) {
        return (
            <div role="alert" className="flex flex-1">
                <EmptyState icon={<TriangleAlert />} title="Could not load issues" description={error} />
            </div>
        )
    }
    if (isLoading) return <IssueListLoading />
    if (items.length === 0) {
        return (
            <EmptyState
                icon={<CircleDot />}
                title="No issues yet"
                description="Create the first issue for this project."
                action={
                    <Button onClick={() => onCreate()}>
                        <Plus /> New issue
                    </Button>
                }
            />
        )
    }

    return (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4">
            <List aria-label="Issues" className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualItem) => {
                    const item = items[virtualItem.index]
                    if (!item) return null
                    if (item.type === "band") {
                        const isSticky = virtualItem.index === activeBand.current
                        const gap = virtualItem.index === 0 ? 0 : BAND_GAP_PX
                        return (
                            <GroupBand
                                key={virtualItem.key}
                                style={isSticky ? stickyStyle : positionStyle(virtualItem.start + gap)}
                                icon={<StatusIcon status={item.status} />}
                                label={item.status.name}
                                collapsed={item.collapsed}
                                onToggle={() => toggleGroup(item.status.status_id)}
                                onToggleAll={setAllCollapsed}
                                actions={
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`New issue in ${item.status.name}`}
                                        onClick={() => onCreate(item.status.status_id)}
                                    >
                                        <Plus />
                                    </Button>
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
                            focused={issue.issue_id === focused?.issue_id}
                            openProperty={picker?.issueId === issue.issue_id ? picker.property : undefined}
                            restoreFocus={!(picker?.issueId === issue.issue_id && picker.openedByHotkey)}
                            onOpenPropertyChange={onPickerChange}
                            onChange={onChange}
                        />
                    )
                })}
            </List>
        </div>
    )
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
    focused: boolean
    openProperty: IssueProperty | undefined
    restoreFocus: boolean
    onOpenPropertyChange: (issueId: string, property: IssueProperty | undefined) => void
    onChange: IssueListProps["onChange"]
} & Omit<React.ComponentProps<"div">, "children" | "title" | "onChange">

const ConnectedRow = memo(function ConnectedRow({
    workspace,
    projectKey,
    issue,
    status,
    statusOptions,
    assignable,
    assignee,
    focused,
    openProperty,
    restoreFocus,
    onOpenPropertyChange,
    onChange,
    ...rest
}: ConnectedRowProps) {
    const key = issueKey({ key: projectKey }, issue)
    const link = useMemo(() => <Link to="/$workspace/issue/$key" params={{ workspace, key }} />, [workspace, key])
    const { issue_id, status_id, priority, assignee_id } = issue
    const wrapProperty = useCallback<WrapProperty>(
        (property, trigger): ReactNode => {
            const openProps = {
                open: openProperty === property,
                onOpenChange: (next: boolean) => onOpenPropertyChange(issue_id, next ? property : undefined),
                restoreFocus,
            }
            if (property === "status") {
                return (
                    <StatusPicker
                        value={status_id}
                        statuses={statusOptions}
                        onChange={(id) => onChange(issue_id, { status_id: id })}
                        {...openProps}
                    >
                        {trigger}
                    </StatusPicker>
                )
            }
            if (property === "priority") {
                return (
                    <PriorityPicker
                        value={priority}
                        onChange={(next) => onChange(issue_id, { priority: next })}
                        {...openProps}
                    >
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
                    {...openProps}
                >
                    {trigger}
                </PersonPicker>
            )
        },
        [
            issue_id,
            status_id,
            priority,
            assignee_id,
            statusOptions,
            assignable,
            openProperty,
            restoreFocus,
            onOpenPropertyChange,
            onChange,
        ],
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
            updated={timeAgo(issue.updated_at)}
            link={link}
            wrapProperty={wrapProperty}
            focused={focused}
        />
    )
})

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
