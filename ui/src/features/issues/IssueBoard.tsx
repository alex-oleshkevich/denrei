import { BoardColumn } from "@denrei/kit/components/app/board-column"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { positionStyle } from "@denrei/kit/components/app/list"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import type { PullRequestLinkProps } from "@denrei/kit/components/app/pull-requests"
import { TabPills } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import {
    type Announcements,
    type CollisionDetection,
    closestCenter,
    DndContext,
    type DragEndEvent,
    DragOverlay,
    type DragStartEvent,
    getClientRect,
    type KeyboardCoordinateGetter,
    KeyboardSensor,
    PointerSensor,
    pointerWithin,
    rectIntersection,
    type UniqueIdentifier,
    useDraggable,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { CircleDot, Plus } from "lucide-react"
import {
    type ComponentProps,
    memo,
    type ReactNode,
    useCallback,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react"
import { commandActions, commandIdsOf, type IssuePickerKind } from "@/commands"
import type { AppView } from "@/features/apps"
import { isOpenRelease, releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import { useAgentChange } from "@/lib/live"
import { appNames } from "./AppPicker"
import type { EpicData } from "./epics-data"
import { FOCUSED_ISSUE_PICKERS, FocusedIssueCommands, KeyboardPicker } from "./FocusedIssue"
import { type GroupLookups, groupDisplayOf } from "./group-display"
import { IssueCard } from "./IssueCard"
import { IssueListError, IssueListLoading } from "./IssueList"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"
import { groupIssues, NO_EPIC, NO_LABEL } from "./issue-groups"
import type { IssueSpendData } from "./issue-spend-data"
import type { IssueChange, IssueData, StatusData } from "./issues-data"
import { labelMap, labelsOf, type WorkspaceLabel } from "./labels-data"
import type { IssueFocus } from "./tracker-navigation"
import { type GroupBy, type IssueViewSearch, NO_APP, NO_RELEASE, UNASSIGNED } from "./view-search"

const CARD_ESTIMATE_PX = 120
const CARD_GAP_PX = 8
const OVERSCAN_CARDS = 6
const KEYBOARD_CODES = { start: ["KeyM"], end: ["KeyM", "Enter"], cancel: ["Escape"] }
const MOVE_INSTRUCTIONS = "Press M to move, arrows to choose a column, M or Enter to drop, Escape to cancel."
const NO_SEARCH: IssueViewSearch = {}
// dnd-kit ignores CSS transforms by default, and the virtualizer places cards with one.
const MEASURING = { draggable: { measure: getClientRect } }

const targetColumn: CollisionDetection = (args) => {
    if (!args.pointerCoordinates) return closestCenter(args)
    const columns = pointerWithin(args)
    return columns.length > 0 ? columns : rectIntersection(args)
}

const moveToNextColumn: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const direction = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0
    const { collisionRect, droppableRects, droppableContainers } = context
    if (!direction || !collisionRect) return undefined

    event.preventDefault()
    const centerX = collisionRect.left + collisionRect.width / 2
    const next = droppableContainers
        .getEnabled()
        .flatMap((column) => {
            const rect = droppableRects.get(column.id)
            return rect ? [rect.left + rect.width / 2] : []
        })
        .filter((x) => (x - centerX) * direction > 1)
        .sort((a, b) => (a - b) * direction)[0]
    return next === undefined ? undefined : { ...currentCoordinates, x: currentCoordinates.x + next - centerX }
}

function moveBetween(ids: readonly string[], source: string, target: string, none: string) {
    const kept = ids.filter((id) => id !== source && id !== target)
    return target === none ? kept : [...kept, target]
}

function groupChange(groupBy: GroupBy, issue: IssueData, source: string, target: string): IssueChange {
    if (groupBy === "status") return { status_id: target }
    if (groupBy === "priority") return { priority: Number(target) }
    if (groupBy === "label") return { label_ids: moveBetween(issue.label_ids, source, target, NO_LABEL) }
    if (groupBy === "app") return { app_ids: moveBetween(issue.app_ids, source, target, NO_APP) }
    if (groupBy === "release") return { release_id: target === NO_RELEASE ? null : target }
    if (groupBy === "epic") return { epic_id: target === NO_EPIC ? null : target }
    return { assignee_id: target === UNASSIGNED ? null : target }
}

function undoChange(issue: IssueData, change: IssueChange): IssueChange {
    const undo: IssueChange = {}
    if ("status_id" in change) undo.status_id = issue.status_id
    if ("priority" in change) undo.priority = issue.priority
    if ("assignee_id" in change) undo.assignee_id = issue.assignee_id
    if ("label_ids" in change) undo.label_ids = issue.label_ids
    if ("epic_id" in change) undo.epic_id = issue.epic_id
    if ("release_id" in change) undo.release_id = issue.release_id
    if ("app_ids" in change) undo.app_ids = issue.app_ids
    return undo
}

type BoardContext = GroupLookups & {
    workspace: string
    projectKey: string
    peopleById: ReadonlyMap<string, PersonOption>
    labelById: ReadonlyMap<string, WorkspaceLabel>
    apps: readonly AppView[]
    pullRequests: ReadonlyMap<string, PullRequestLinkProps> | undefined
    spend: ReadonlyMap<string, IssueSpendData> | undefined
    hide: IssueViewSearch["hide"]
    getActions?: (issue: IssueData) => readonly RowMenuAction[]
}

type BoardCardProps = Omit<ComponentProps<"div">, "title" | "children"> & { issue: IssueData; board: BoardContext }

const BoardCard = memo(function BoardCard({ issue, board, ...props }: BoardCardProps) {
    const key = issueKey({ key: board.projectKey }, issue)
    const link = useMemo(
        () => (
            <Link
                to="/$workspace/issue/$key"
                params={{ workspace: board.workspace, key }}
                data-issue-id={issue.issue_id}
                tabIndex={-1}
            />
        ),
        [board.workspace, key, issue.issue_id],
    )
    const labels = useMemo(() => labelsOf(issue.label_ids, board.labelById), [issue.label_ids, board.labelById])
    const change = useAgentChange("issues", issue.issue_id)
    const release = issue.release_id ? board.releaseById.get(issue.release_id) : undefined
    return (
        <IssueCard
            {...props}
            change={change}
            changeValue={issue.updated_at}
            issueKey={key}
            title={issue.title}
            type={issue.type}
            status={board.statusById.get(issue.status_id)}
            priority={issue.priority}
            assignee={issue.assignee_id ? board.peopleById.get(issue.assignee_id) : undefined}
            delegate={issue.delegate_id ? board.peopleById.get(issue.delegate_id) : undefined}
            labels={labels}
            release={release && releaseLabel(release)}
            releaseStatus={release?.status}
            apps={appNames(issue.app_ids, board.apps)}
            pullRequest={board.pullRequests?.get(issue.issue_id)}
            spend={board.spend?.get(issue.issue_id)}
            hide={board.hide}
            updated={compactAgo(issue.updated_at)}
            link={link}
            menu={
                board.getActions && (
                    <RowMenu
                        label={`Actions for ${key} · ${issue.title}`}
                        getActions={() => board.getActions?.(issue) ?? []}
                    />
                )
            }
        />
    )
})

type DraggableCardProps = BoardCardProps & {
    group_id: string
    isDraggable: boolean
    onOpen: (issue: IssueData) => void
    onPeek: (issue: IssueData) => void
    onFocusCard: (issue: IssueData) => void
    getActions: (issue: IssueData) => readonly RowMenuAction[]
}

const draggableAttributes = { role: "group", roleDescription: "draggable card" } as const

function DraggableCardView({
    issue,
    group_id,
    isDraggable,
    onOpen,
    onPeek,
    onFocusCard,
    getActions: _getActions,
    ref,
    ...props
}: DraggableCardProps & { ref: (node: HTMLDivElement | null) => void }) {
    const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
        id: `${group_id}:${issue.issue_id}`,
        data: { group_id, issue_id: issue.issue_id },
        disabled: !isDraggable,
        attributes: draggableAttributes,
    })
    const setRef = useCallback(
        (node: HTMLDivElement | null) => {
            setNodeRef(node)
            ref(node)
        },
        [setNodeRef, ref],
    )
    return (
        <BoardCard
            {...props}
            {...attributes}
            {...listeners}
            onFocus={() => onFocusCard(issue)}
            onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return
                listeners?.onKeyDown?.(event)
                if (isDragging) return
                if (event.code === "Space") {
                    event.preventDefault()
                    onPeek(issue)
                }
                if (event.key === "Enter") onOpen(issue)
            }}
            ref={setRef}
            issue={issue}
            aria-label={issue.title}
            className={cn(isDragging && "opacity-40")}
        />
    )
}

const DraggableCard = withContextMenu(DraggableCardView, ({ issue, getActions }) => getActions(issue))

type BoardLaneProps = {
    focus?: IssueBoardProps["focus"]
    group_id: string
    issues: IssueData[]
    groupBy: GroupBy
    board: BoardContext
    collapsed: boolean
    onCollapsedChange?: (group_id: string, collapsed: boolean) => void
    onOpen: (issue: IssueData) => void
    onPeek: (issue: IssueData) => void
    onFocusCard: (issue: IssueData) => void
    getActions: DraggableCardProps["getActions"]
}

const BoardLane = memo(function BoardLane({
    focus,
    group_id,
    issues,
    groupBy,
    board,
    collapsed,
    onCollapsedChange,
    onOpen,
    onPeek,
    onFocusCard,
    getActions,
}: BoardLaneProps) {
    const display = groupDisplayOf(groupBy, group_id, board)
    const [body, setBody] = useState<HTMLDivElement | null>(null)
    const virtualizer = useVirtualizer({
        count: issues.length,
        getScrollElement: () => body,
        estimateSize: () => CARD_ESTIMATE_PX,
        gap: CARD_GAP_PX,
        getItemKey: (index) => issues[index]?.issue_id ?? index,
        overscan: OVERSCAN_CARDS,
    })
    const toggle = useCallback((next: boolean) => onCollapsedChange?.(group_id, next), [group_id, onCollapsedChange])
    useLayoutEffect(() => {
        if (!focus || focus.applied.current || !body?.clientHeight) return
        const index = issues.findIndex((issue) => issue.issue_id === focus.focus_issue_id)
        if (index < 0) return
        const card = body.querySelector<HTMLElement>(`[data-index="${index}"]`)
        if (!card) return virtualizer.scrollToIndex(index, { align: "center" })
        card.focus()
        if (document.activeElement !== card) return
        focus.applied.current = true
        card.scrollIntoView({ block: "nearest", inline: "nearest" })
    })
    return (
        <BoardColumn
            id={group_id}
            title={display.label}
            icon={display.icon}
            empty="No issues"
            hidesHeader={!onCollapsedChange}
            collapsed={collapsed}
            onCollapsedChange={onCollapsedChange && toggle}
            bodyRef={setBody}
            bodyClassName="min-h-0 flex-1 max-md:pb-create-button"
        >
            {issues.length > 0 ? (
                <div className="relative w-full shrink-0" style={{ height: virtualizer.getTotalSize() }}>
                    {virtualizer.getVirtualItems().map((item) => {
                        const issue = issues[item.index]
                        return (
                            issue && (
                                <DraggableCard
                                    key={item.key}
                                    ref={virtualizer.measureElement}
                                    data-index={item.index}
                                    style={positionStyle(item.start)}
                                    issue={issue}
                                    board={board}
                                    group_id={group_id}
                                    isDraggable={groupBy !== "none"}
                                    onOpen={onOpen}
                                    onPeek={onPeek}
                                    onFocusCard={onFocusCard}
                                    getActions={getActions}
                                />
                            )
                        )
                    })}
                </div>
            ) : undefined}
        </BoardColumn>
    )
})

export type IssueBoardProps = {
    focus?: IssueFocus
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
    /** Includes sub-issues that the current filters hide. */
    hasSubIssues: (issue_id: string) => boolean
    onChange: (issue_id: string, change: IssueChange) => Promise<boolean>
    onOpen: (issue: IssueData) => void
    onPeek: (issue: IssueData) => void
    onDelete?: (issue: IssueData) => void
    empty?: ReactNode
    onCreate?: () => void
}

export function IssueBoard({
    focus,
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
    hasSubIssues,
    onChange,
    onOpen,
    onPeek,
    onDelete,
    empty,
    onCreate,
}: IssueBoardProps) {
    const { groupBy = "status", orderBy, completed, hide } = search
    const [collapsedByUser, setCollapsedByUser] = useState<ReadonlyMap<string, boolean>>(new Map())
    const [dragged, setDragged] = useState<IssueData>()
    const [focusedId, setFocusedId] = useState<string>()
    const [keyPicker, setKeyPicker] = useState<{ issueId: string; kind: IssuePickerKind }>()
    const focusCard = useCallback((issue: IssueData) => setFocusedId(issue.issue_id), [])
    const onDeleteRef = useRef(onDelete)
    useLayoutEffect(() => {
        onDeleteRef.current = onDelete
    })
    const cardContext = useCallback(
        (issue: IssueData) =>
            issueCommandContext({
                issue,
                key: issueKey({ key: projectKey }, issue),
                pickers: FOCUSED_ISSUE_PICKERS,
                openPicker: (kind) => setKeyPicker({ issueId: issue.issue_id, kind }),
                onDelete: onDeleteRef.current && (() => onDeleteRef.current?.(issue)),
            }),
        [projectKey],
    )
    const getActions = useCallback(
        (issue: IssueData) => commandActions(commandIdsOf("issue"), { workspace, issue: cardContext(issue) }),
        [workspace, cardContext],
    )

    const labelIds = useMemo(
        () => labels.filter((label) => !label.archived_at).map((label) => label.label_id),
        [labels],
    )
    const epicIds = useMemo(() => epics.map((epic) => epic.epic_id), [epics])
    const releaseIds = useMemo(() => releases.map((release) => release.release_id), [releases])
    const appIds = useMemo(() => apps.map((app) => app.app_id), [apps])
    const groups = useMemo(() => {
        const frozenIds = new Set(releases.filter((release) => !isOpenRelease(release)).map((r) => r.release_id))
        const grouped = groupIssues(
            issues,
            statuses,
            assignable.map((person) => person.id),
            { groupBy, orderBy, completed, keepEmpty: groupBy !== "none", labelIds, epicIds, releaseIds, appIds },
        )
        // A released or canceled release takes no issue, so it gets a column only while it has one.
        return grouped.filter((group) => group.issues.length > 0 || !frozenIds.has(group.group_id))
    }, [issues, statuses, assignable, groupBy, orderBy, completed, labelIds, epicIds, releases, releaseIds, appIds])
    const isMobile = useIsMobile()
    const [activeGroupId, setActiveGroupId] = useState<string>()
    const requested = useRef<IssueBoardProps["focus"]>(undefined)
    useLayoutEffect(() => {
        if (!focus || focus.applied.current || requested.current === focus) return
        const group = groups.find((group) => group.issues.some((issue) => issue.issue_id === focus.focus_issue_id))
        if (!group) return
        requested.current = focus
        setActiveGroupId(group.group_id)
        setCollapsedByUser((previous) => new Map(previous).set(group.group_id, false))
    }, [focus, groups])
    const board = useMemo<BoardContext>(
        () => ({
            workspace,
            projectKey,
            statusById: new Map(statuses.map((status) => [status.status_id, status])),
            peopleById: new Map(people.map((person) => [person.id, person])),
            labelById: labelMap(labels),
            epicById: new Map(epics.map((epic) => [epic.epic_id, epic])),
            releaseById: new Map(releases.map((release) => [release.release_id, release])),
            appById: new Map(apps.map((app) => [app.app_id, app])),
            apps,
            pullRequests,
            spend,
            hide,
            getActions: isMobile ? getActions : undefined,
        }),
        [
            workspace,
            projectKey,
            statuses,
            people,
            labels,
            epics,
            releases,
            apps,
            pullRequests,
            spend,
            hide,
            isMobile,
            getActions,
        ],
    )
    const setCollapsed = useCallback(
        (group_id: string, collapsed: boolean) =>
            setCollapsedByUser((previous) => new Map(previous).set(group_id, collapsed)),
        [],
    )
    const pointerSensor = useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
    const keyboardSensor = useSensor(KeyboardSensor, {
        coordinateGetter: moveToNextColumn,
        scrollBehavior: "auto",
        keyboardCodes: KEYBOARD_CODES,
    })
    // Phones show one column at a time and move a card from its "···" menu, so a touch never starts a drag.
    const sensors = useSensors(isMobile ? undefined : pointerSensor, keyboardSensor)

    const draggedIssue = (active: DragStartEvent["active"]) =>
        issues.find((issue) => issue.issue_id === active.data.current?.issue_id)
    const columnDisplay = (id: UniqueIdentifier) => groupDisplayOf(groupBy, String(id), board)
    const columnName = (id: UniqueIdentifier) => columnDisplay(id).label
    const cardName = (active: DragStartEvent["active"]) => {
        const issue = draggedIssue(active)
        return issue ? issueKey({ key: projectKey }, issue) : "card"
    }
    const announcements: Announcements = {
        onDragStart: ({ active }) => `Picked up ${cardName(active)} from ${columnName(active.data.current?.group_id)}.`,
        onDragOver: ({ active, over }) =>
            over ? `${cardName(active)} is over ${columnName(over.id)}.` : `${cardName(active)} is not over a column.`,
        onDragEnd: ({ active, over }) =>
            over ? `${cardName(active)} was dropped in ${columnName(over.id)}.` : `${cardName(active)} was dropped.`,
        onDragCancel: ({ active }) => `Moving ${cardName(active)} was cancelled.`,
    }
    const onDragStart = ({ active }: DragStartEvent) => setDragged(draggedIssue(active))
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        setDragged(undefined)
        const issue = draggedIssue(active)
        const source = active.data.current?.group_id
        const target = over && String(over.id)
        if (!issue || !target || target === source) return

        const change = groupChange(groupBy, issue, source, target)
        const undo = undoChange(issue, change)
        const previousRelease = issue.release_id ? board.releaseById.get(issue.release_id) : undefined
        // The server moves open sub-issues along and locks releases past planning, so neither move has a simple way back.
        const canUndo =
            groupBy !== "release" ||
            (!hasSubIssues(issue.issue_id) && (!previousRelease || previousRelease.stage === "planning"))
        onChange(issue.issue_id, change).then((saved) => {
            if (!saved) return
            toast.add({
                title: `${issueKey({ key: projectKey }, issue)} moved to ${columnName(target)}`,
                actionProps: canUndo ? { children: "Undo", onClick: () => onChange(issue.issue_id, undo) } : undefined,
            })
        })
    }

    const activeGroup = groups.find((group) => group.group_id === activeGroupId) ?? groups[0]
    const visibleIssues = isMobile ? activeGroup?.issues : issues
    const focusedIssue = visibleIssues?.find((issue) => issue.issue_id === focusedId)
    const keyPickerIssue = keyPicker && visibleIssues?.find((issue) => issue.issue_id === keyPicker.issueId)

    if (error) return <IssueListError message={error} onRetry={onRetry} />
    if (isLoading) return <IssueListLoading />
    if (issues.length === 0) {
        return (
            empty ?? (
                <EmptyState
                    icon={<CircleDot />}
                    title="No issues yet"
                    description="Create the first issue for this project."
                    action={
                        onCreate && (
                            <Button onClick={onCreate}>
                                <Plus /> New issue
                            </Button>
                        )
                    }
                />
            )
        )
    }

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={targetColumn}
            measuring={MEASURING}
            accessibility={{ announcements, screenReaderInstructions: { draggable: MOVE_INSTRUCTIONS } }}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragged(undefined)}
        >
            {isMobile && (
                <TabPills
                    aria-label="Board columns"
                    items={groups.map(({ group_id }) => ({ value: group_id, ...columnDisplay(group_id) }))}
                    value={activeGroup?.group_id ?? ""}
                    onChange={setActiveGroupId}
                    className="shrink-0 overflow-x-auto px-4 pb-2"
                />
            )}
            <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-3 pb-3 max-md:px-4">
                {(isMobile && activeGroup ? [activeGroup] : groups).map((group) => (
                    <BoardLane
                        focus={focus}
                        key={group.group_id}
                        group_id={group.group_id}
                        issues={group.issues}
                        groupBy={groupBy}
                        board={board}
                        collapsed={!isMobile && (collapsedByUser.get(group.group_id) ?? group.issues.length === 0)}
                        onCollapsedChange={isMobile ? undefined : setCollapsed}
                        onOpen={onOpen}
                        onPeek={onPeek}
                        onFocusCard={focusCard}
                        getActions={getActions}
                    />
                ))}
            </div>
            <DragOverlay dropAnimation={null}>
                {dragged && (
                    <BoardCard issue={dragged} board={board} className="w-76 rotate-1 cursor-grabbing shadow-medium" />
                )}
            </DragOverlay>
            {focusedIssue && <FocusedIssueCommands context={cardContext(focusedIssue)} />}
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
        </DndContext>
    )
}
