import { EmptyState } from "@denrei/kit/components/app/chrome"
import { GroupBand, List, type ListRowProps, positionStyle } from "@denrei/kit/components/app/list"
import { type PersonOption, PersonPicker } from "@denrei/kit/components/app/pickers"
import type { PullRequestLinkProps } from "@denrei/kit/components/app/pull-requests"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link, useLocation, useRouter } from "@tanstack/react-router"
import { useVirtualizer, type VirtualItem } from "@tanstack/react-virtual"
import { CircleDot, Plus, TriangleAlert } from "lucide-react"
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import { commandActions, commandIdsOf, type IssuePickerKind, usePageCommandContext } from "@/commands"
import type { AppView } from "@/features/apps"
import { releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import { useAgentChange } from "@/lib/live"
import { stickyStyle, useStickyBand } from "@/lib/use-sticky-band"
import { appNames } from "./AppPicker"
import type { EpicData } from "./epics-data"
import { FOCUSED_ISSUE_PICKERS, FocusedIssueCommands, KeyboardPicker } from "./FocusedIssue"
import { groupDisplayOf } from "./group-display"
import { DelegatePicker } from "./IssuePropertyPickers"
import { IssueRow, type WrapProperty } from "./IssueRow"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"
import { groupIssues, type IssueGroup } from "./issue-groups"
import type { StatusIconData } from "./issue-icons"
import type { IssueSpendData } from "./issue-spend-data"
import type { IssueChange, IssueData, StatusData } from "./issues-data"
import { labelMap, labelsOf, type WorkspaceLabel } from "./labels-data"
import { PriorityPicker } from "./PriorityPicker"
import { StatusPicker } from "./StatusPicker"
import type { IssueViewSearch } from "./view-search"

const BAND_GAP_PX = 4
const BAND_ESTIMATE_PX = 36
const MOBILE_BAND_PX = 44
const ROW_ESTIMATE_PX = 40
const MOBILE_ROW_ESTIMATE_PX = 64
const OVERSCAN_ROWS = 12
const SKELETON_ROWS = 8
const SAVED_LIST_POSITIONS = 8
const LOADING_ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, row) => `loading-${row}`)

type RowItem = { type: "row"; group_id: string; issue: IssueData }
type ListItem = { type: "band"; group: IssueGroup; collapsed: boolean } | RowItem

const rowKeyOf = ({ group_id, issue }: RowItem) => `${group_id}:${issue.issue_id}`
const listItemKey = (item: ListItem) => (item.type === "band" ? `band:${item.group.group_id}` : rowKeyOf(item))

const NO_COLLAPSED: ReadonlySet<string> = new Set()
const NO_SEARCH: IssueViewSearch = {}

const phoneListPositions = new Map<
    string,
    { scrollTop: number; measurements: VirtualItem[]; collapsed: ReadonlySet<string> }
>()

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
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    pullRequests?: ReadonlyMap<string, PullRequestLinkProps>
    spend?: ReadonlyMap<string, IssueSpendData>
    search?: IssueViewSearch
    isLoading?: boolean
    error?: string
    onRetry?: () => void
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
    releases,
    apps,
    pullRequests,
    spend,
    search = NO_SEARCH,
    isLoading,
    error,
    onRetry,
    onChange,
    onOpen,
    onPeek,
    onDelete,
    onCursorMove,
    empty,
    onCreate,
}: IssueListProps) {
    const router = useRouter()
    const isMobile = useIsMobile()
    const historyKey = useLocation({ select: ({ state }) => (isMobile ? state.__TSR_key : undefined) })
    const savedPosition = historyKey ? phoneListPositions.get(historyKey) : undefined
    const [collapsed, setCollapsed] = useState(savedPosition?.collapsed ?? NO_COLLAPSED)

    const { groupBy = "status", orderBy, completed, hide } = search
    const labelIds = useMemo(
        () => labels.filter((label) => !label.archived_at).map((label) => label.label_id),
        [labels],
    )
    const epicIds = useMemo(() => epics.map((epic) => epic.epic_id), [epics])
    const releaseIds = useMemo(() => releases.map((release) => release.release_id), [releases])
    const appIds = useMemo(() => apps.map((app) => app.app_id), [apps])
    const groups = useMemo(
        () =>
            groupIssues(
                issues,
                statuses,
                people.map((person) => person.id),
                { groupBy, orderBy, completed, labelIds, epicIds, releaseIds, appIds },
            ),
        [issues, statuses, people, groupBy, orderBy, completed, labelIds, epicIds, releaseIds, appIds],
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

    const rowItems = useMemo(() => items.flatMap((item) => (item.type === "row" ? [item] : [])), [items])
    const bandIndexes = useMemo(() => items.flatMap((item, index) => (item.type === "band" ? [index] : [])), [items])

    const scrollRef = useRef<HTMLDivElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const { activeBand, rangeExtractor } = useStickyBand(bandIndexes)
    const bandHeight = isMobile ? MOBILE_BAND_PX : BAND_ESTIMATE_PX
    const lastRowHeight = useRef(ROW_ESTIMATE_PX)
    const estimateSize = (index: number) => {
        if (items[index]?.type === "band") return bandHeight + (index === 0 ? 0 : BAND_GAP_PX)
        return isMobile ? MOBILE_ROW_ESTIMATE_PX : lastRowHeight.current
    }
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        initialOffset: () => {
            if (!savedPosition) return 0
            const measured = new Map(
                savedPosition.measurements.map(({ key, start, size }, rank) => [key, { start, size, rank }]),
            )
            let start = 0
            let offset = savedPosition.scrollTop
            let bestRank = savedPosition.measurements.length

            for (const [index, item] of items.entries()) {
                const previous = measured.get(listItemKey(item))
                if (previous && previous.rank < bestRank) {
                    offset = start + savedPosition.scrollTop - previous.start
                    bestRank = previous.rank
                    if (bestRank === 0) break
                }
                start += previous?.size ?? estimateSize(index)
            }
            return Math.max(0, offset)
        },
        initialMeasurementsCache: savedPosition?.measurements,
        estimateSize,
        measureElement: (element) => {
            const height = element.getBoundingClientRect().height
            if (!isMobile && height > 0 && element.hasAttribute("data-list-row")) lastRowHeight.current = height
            return height
        },
        getItemKey: (index) => {
            const item = items[index]
            return item ? listItemKey(item) : index
        },
        rangeExtractor,
        scrollPaddingStart: bandHeight,
        overscan: OVERSCAN_ROWS,
    })

    useLayoutEffect(() => {
        if (!historyKey) return
        const issuePath = `/${workspace}/issue/`
        return router.subscribe("onBeforeLoad", ({ fromLocation, toLocation }) => {
            if (fromLocation?.state.__TSR_key !== historyKey || !toLocation.pathname.startsWith(issuePath)) return
            const scroller = scrollRef.current
            if (!scroller) return
            const { scrollTop, clientHeight } = scroller
            const visibleTop = scrollTop + (groupBy === "none" ? 0 : MOBILE_BAND_PX)
            const visibleBottom = scrollTop + clientHeight
            const openedIssueKey = toLocation.pathname.slice(issuePath.length)
            const candidates = virtualizer.getVirtualItems().flatMap((measurement) => {
                const item = items[measurement.index]
                if (item?.type !== "row") return []
                const isVisible = measurement.end > visibleTop && measurement.start < visibleBottom
                if (!isVisible && !virtualizer.itemSizeCache.has(measurement.key)) return []
                const isOpened = issueKey({ key: projectKey }, item.issue) === openedIssueKey
                return [{ measurement, isVisible, isOpened }]
            })
            // Editing the opened issue can move it to a different position in the list.
            candidates.sort((a, b) => {
                if (a.isOpened !== b.isOpened) return a.isOpened ? 1 : -1
                if (a.isVisible !== b.isVisible) return a.isVisible ? -1 : 1
                return Math.abs(a.measurement.start - visibleTop) - Math.abs(b.measurement.start - visibleTop)
            })

            phoneListPositions.delete(historyKey)
            phoneListPositions.set(historyKey, {
                scrollTop,
                measurements: candidates.map(({ measurement }) => measurement),
                collapsed,
            })
            if (phoneListPositions.size > SAVED_LIST_POSITIONS) {
                const oldest = phoneListPositions.keys().next()
                if (!oldest.done) phoneListPositions.delete(oldest.value)
            }
        })
    }, [collapsed, groupBy, historyKey, items, projectKey, router, virtualizer, workspace])

    const [cursor, setCursor] = useState<{ rowKey: string | undefined; isByKeyboard: boolean }>()
    const cursorKey = cursor?.rowKey
    const cursorIndex = rowItems.findIndex((row) => rowKeyOf(row) === cursorKey)
    const focusedRow = cursorIndex < 0 ? undefined : rowItems[cursorIndex]
    const focused = focusedRow?.issue
    const [keyPicker, setKeyPicker] = useState<{ issueId: string; kind: IssuePickerKind }>()
    const keyPickerIssue = keyPicker && issues.find((issue) => issue.issue_id === keyPicker.issueId)
    if (keyPicker && !keyPickerIssue) setKeyPicker(undefined)
    const onDeleteRef = useRef(onDelete)
    useLayoutEffect(() => {
        onDeleteRef.current = onDelete
    })

    const moveCursor = (delta: 1 | -1) => {
        if (rowItems.length === 0) return
        const fallback = delta > 0 ? 0 : rowItems.length - 1
        const next =
            rowItems[cursorIndex < 0 ? fallback : Math.max(0, Math.min(rowItems.length - 1, cursorIndex + delta))]
        if (!next) return
        const nextKey = rowKeyOf(next)
        setCursor({ rowKey: nextKey, isByKeyboard: true })
        onCursorMove?.(next.issue)
        virtualizer.scrollToIndex(
            items.findIndex((item) => item.type === "row" && rowKeyOf(item) === nextKey),
            { align: "auto" },
        )
    }
    const rowContext = useCallback(
        (issue: IssueData) =>
            issueCommandContext({
                issue,
                key: issueKey({ key: projectKey }, issue),
                pickers: FOCUSED_ISSUE_PICKERS,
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
        setCursor({ rowKey: event.currentTarget.dataset.rowKey, isByKeyboard: false })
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
    const releaseById = useMemo(() => new Map(releases.map((release) => [release.release_id, release])), [releases])
    const appById = useMemo(() => new Map(apps.map((app) => [app.app_id, app])), [apps])
    const groupDisplay = (groupId: string) =>
        groupDisplayOf(groupBy, groupId, { statusById, peopleById, labelById, epicById, releaseById, appById })

    if (error) return <IssueListError message={error} onRetry={onRetry} />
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
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto pb-4 max-md:pb-create-button">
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
                    const rowKey = rowKeyOf(item)
                    const release = issue.release_id ? releaseById.get(issue.release_id) : undefined
                    return (
                        <ConnectedRow
                            key={virtualItem.key}
                            ref={virtualizer.measureElement}
                            data-index={virtualItem.index}
                            data-issue-id={issue.issue_id}
                            data-row-key={rowKey}
                            style={positionStyle(virtualItem.start)}
                            onMouseEnter={onRowHover}
                            workspace={workspace}
                            projectKey={projectKey}
                            issue={issue}
                            status={statusById.get(issue.status_id)}
                            statusOptions={statusOptions}
                            assignable={assignable}
                            agents={agents}
                            assignee={issue.assignee_id ? peopleById.get(issue.assignee_id) : undefined}
                            delegate={issue.delegate_id ? peopleById.get(issue.delegate_id) : undefined}
                            labelById={labelById}
                            release={release && releaseLabel(release)}
                            releaseStatus={release?.status}
                            apps={appNames(issue.app_ids, apps)}
                            pullRequest={pullRequests?.size ? (pullRequests.get(issue.issue_id) ?? null) : undefined}
                            spend={spend?.get(issue.issue_id)}
                            hide={hide}
                            focused={rowKey === cursorKey && (cursor?.isByKeyboard ? "keyboard" : true)}
                            showMenu={isMobile}
                            onChange={onChange}
                            getActions={getActions}
                        />
                    )
                })}
            </List>
            {focusedRow && <FocusedIssueCommands context={rowContext(focusedRow.issue)} />}
            {keyPicker && keyPickerIssue && (
                <KeyboardPicker
                    workspace={workspace}
                    projectKey={projectKey}
                    issue={keyPickerIssue}
                    kind={keyPicker.kind}
                    issues={issues}
                    epics={epics}
                    releases={releases}
                    apps={apps}
                    statuses={statuses}
                    people={people}
                    assignable={assignable}
                    agents={agents}
                    labels={labels}
                    onChange={onChange}
                    onClose={(kind) => setKeyPicker((current) => (current?.kind === kind ? undefined : current))}
                />
            )}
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
    agents: readonly PersonOption[]
    assignee: PersonOption | undefined
    delegate: PersonOption | undefined
    labelById: ReadonlyMap<string, WorkspaceLabel>
    release: string | undefined
    releaseStatus: StatusIconData | undefined
    apps: string
    pullRequest: PullRequestLinkProps | null | undefined
    spend: IssueSpendData | undefined
    hide: IssueViewSearch["hide"]
    focused: ListRowProps["focused"]
    showMenu: boolean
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
    agents,
    assignee,
    delegate,
    labelById,
    release,
    releaseStatus,
    apps,
    pullRequest,
    spend,
    hide,
    focused,
    showMenu,
    onChange,
    getActions,
    ...rest
}: ConnectedRowProps) {
    const key = issueKey({ key: projectKey }, issue)
    const link = useMemo(() => <Link to="/$workspace/issue/$key" params={{ workspace, key }} />, [workspace, key])
    const { issue_id, status_id, priority, assignee_id, delegate_id, label_ids } = issue
    const change = useAgentChange("issues", issue_id)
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
            if (property === "delegate") {
                return (
                    <DelegatePicker
                        value={delegate_id ?? undefined}
                        agents={agents}
                        onChange={(id) => onChange(issue_id, { delegate_id: id })}
                        align="end"
                    >
                        {trigger}
                    </DelegatePicker>
                )
            }
            return (
                <PersonPicker
                    value={assignee_id ?? undefined}
                    people={assignable}
                    onChange={(id) => onChange(issue_id, { assignee_id: id ?? null })}
                    align="end"
                    title="Assignee"
                >
                    {trigger}
                </PersonPicker>
            )
        },
        [issue_id, status_id, priority, assignee_id, delegate_id, statusOptions, assignable, agents, onChange],
    )
    const menu = useMemo(
        () =>
            showMenu && (
                <RowMenu
                    label={`Actions for ${key} · ${issue.title}`}
                    getActions={() => getActions(issue)}
                    className="-mr-2"
                />
            ),
        [showMenu, key, issue, getActions],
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
            canDelegate
            labels={labels}
            release={release}
            releaseStatus={releaseStatus}
            apps={apps}
            pullRequest={pullRequest}
            spend={spend}
            hide={hide}
            updated={compactAgo(issue.updated_at)}
            link={link}
            wrapProperty={showMenu ? undefined : wrapProperty}
            actions={menu}
            focused={focused}
            change={change}
            changeValue={issue.updated_at}
        />
    )
}

const ConnectedRow = withContextMenu(ConnectedRowView, ({ issue, getActions }) => getActions(issue))

type IssueListErrorProps = { message: string; onRetry?: () => void }

export function IssueListError({ message, onRetry }: IssueListErrorProps) {
    return (
        <div role="alert" className="flex flex-1">
            <EmptyState
                icon={<TriangleAlert />}
                title="Could not load issues"
                description={message}
                action={onRetry && <Button onClick={onRetry}>Retry</Button>}
            />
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
