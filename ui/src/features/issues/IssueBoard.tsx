import { BoardColumn } from "@denrei/kit/components/app/board-column"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { toast } from "@denrei/kit/components/ui/toast"
import { cn } from "@denrei/kit/lib/utils"
import {
    DndContext,
    type DragEndEvent,
    DragOverlay,
    type DragStartEvent,
    type KeyboardCoordinateGetter,
    KeyboardSensor,
    PointerSensor,
    useDraggable,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { Link } from "@tanstack/react-router"
import { useVirtualizer } from "@tanstack/react-virtual"
import { CircleDot } from "lucide-react"
import { type ComponentProps, memo, useCallback, useMemo, useState } from "react"
import { groupDisplayOf } from "./group-display"
import { IssueCard } from "./IssueCard"
import { IssueListError, IssueListLoading } from "./IssueList"
import { issueKey, timeAgo } from "./issue-format"
import { groupIdOf, groupIssues, UNASSIGNED } from "./issue-groups"
import type { IssueChange, IssueData, StatusData } from "./issues-data"
import { labelMap, labelsOf, type WorkspaceLabel } from "./labels-data"
import type { GroupBy, IssueViewSearch } from "./view-search"

const CARD_ESTIMATE_PX = 120
const CARD_GAP_PX = 8
const OVERSCAN_CARDS = 6
const NO_SEARCH: IssueViewSearch = {}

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

function groupChange(groupBy: GroupBy, group_id: string): IssueChange {
    if (groupBy === "status") return { status_id: group_id }
    if (groupBy === "priority") return { priority: Number(group_id) }
    return { assignee_id: group_id === UNASSIGNED ? null : group_id }
}

type BoardContext = {
    workspace: string
    projectKey: string
    statusById: ReadonlyMap<string, StatusData>
    peopleById: ReadonlyMap<string, PersonOption>
    labelById: ReadonlyMap<string, WorkspaceLabel>
    hide: IssueViewSearch["hide"]
}

type BoardCardProps = Omit<ComponentProps<"div">, "title" | "children"> & { issue: IssueData; board: BoardContext }

const BoardCard = memo(function BoardCard({ issue, board, ...props }: BoardCardProps) {
    const key = issueKey({ key: board.projectKey }, issue)
    const link = useMemo(
        () => <Link to="/$workspace/issue/$key" params={{ workspace: board.workspace, key }} />,
        [board.workspace, key],
    )
    const labels = useMemo(() => labelsOf(issue.label_ids, board.labelById), [issue.label_ids, board.labelById])
    return (
        <IssueCard
            {...props}
            issueKey={key}
            title={issue.title}
            status={board.statusById.get(issue.status_id)}
            priority={issue.priority}
            assignee={issue.assignee_id ? board.peopleById.get(issue.assignee_id) : undefined}
            labels={labels}
            hide={board.hide}
            updated={timeAgo(issue.updated_at)}
            link={link}
        />
    )
})

type DraggableCardProps = BoardCardProps & { group_id: string; isDraggable: boolean }

const draggableAttributes = { role: "group", roleDescription: "draggable card" } as const

function DraggableCard({
    issue,
    group_id,
    isDraggable,
    ref,
    ...props
}: DraggableCardProps & { ref: (node: HTMLDivElement | null) => void }) {
    const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
        id: issue.issue_id,
        data: { group_id },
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
            ref={setRef}
            issue={issue}
            aria-label={issue.title}
            className={cn(isDragging && "opacity-40")}
        />
    )
}

type BoardLaneProps = {
    group_id: string
    issues: IssueData[]
    groupBy: GroupBy
    board: BoardContext
    collapsed: boolean
    onCollapsedChange: (group_id: string, collapsed: boolean) => void
}

const BoardLane = memo(function BoardLane({
    group_id,
    issues,
    groupBy,
    board,
    collapsed,
    onCollapsedChange,
}: BoardLaneProps) {
    const display = groupDisplayOf(groupBy, board.statusById, board.peopleById, group_id)
    const [body, setBody] = useState<HTMLDivElement | null>(null)
    const virtualizer = useVirtualizer({
        count: issues.length,
        getScrollElement: () => body,
        estimateSize: () => CARD_ESTIMATE_PX,
        gap: CARD_GAP_PX,
        getItemKey: (index) => issues[index]?.issue_id ?? index,
        overscan: OVERSCAN_CARDS,
    })
    const toggle = useCallback((next: boolean) => onCollapsedChange(group_id, next), [group_id, onCollapsedChange])
    return (
        <BoardColumn
            id={group_id}
            title={display.label}
            icon={display.icon}
            empty="No issues"
            collapsed={collapsed}
            onCollapsedChange={toggle}
            bodyRef={setBody}
            bodyClassName="min-h-0 flex-1"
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
                                    style={{
                                        position: "absolute",
                                        top: 0,
                                        left: 0,
                                        width: "100%",
                                        transform: `translateY(${item.start}px)`,
                                    }}
                                    issue={issue}
                                    board={board}
                                    group_id={group_id}
                                    isDraggable={groupBy !== "none"}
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
    workspace: string
    projectKey: string
    issues: readonly IssueData[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    search?: IssueViewSearch
    isLoading?: boolean
    error?: string
    onChange: (issue_id: string, change: IssueChange) => void
}

export function IssueBoard({
    workspace,
    projectKey,
    issues,
    statuses,
    people,
    labels,
    search = NO_SEARCH,
    isLoading,
    error,
    onChange,
}: IssueBoardProps) {
    const { groupBy = "status", orderBy, completed, hide } = search
    const [collapsedByUser, setCollapsedByUser] = useState<ReadonlyMap<string, boolean>>(new Map())
    const [dragged, setDragged] = useState<IssueData>()

    const groups = useMemo(
        () =>
            groupIssues(
                issues,
                statuses,
                people.map((person) => person.id),
                { groupBy, orderBy, completed, keepEmpty: groupBy !== "none" },
            ),
        [issues, statuses, people, groupBy, orderBy, completed],
    )
    const board = useMemo<BoardContext>(
        () => ({
            workspace,
            projectKey,
            statusById: new Map(statuses.map((status) => [status.status_id, status])),
            peopleById: new Map(people.map((person) => [person.id, person])),
            labelById: labelMap(labels),
            hide,
        }),
        [workspace, projectKey, statuses, people, labels, hide],
    )
    const setCollapsed = useCallback(
        (group_id: string, collapsed: boolean) =>
            setCollapsedByUser((previous) => new Map(previous).set(group_id, collapsed)),
        [],
    )
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: moveToNextColumn, scrollBehavior: "auto" }),
    )

    const onDragStart = ({ active }: DragStartEvent) => setDragged(issues.find((issue) => issue.issue_id === active.id))
    const onDragEnd = ({ active, over }: DragEndEvent) => {
        setDragged(undefined)
        const issue = issues.find((candidate) => candidate.issue_id === active.id)
        const target = over && String(over.id)
        if (!issue || !target || target === groupIdOf(issue, groupBy)) return

        const undo = groupChange(groupBy, groupIdOf(issue, groupBy))
        onChange(issue.issue_id, groupChange(groupBy, target))
        toast.add({
            title: `${issueKey({ key: projectKey }, issue)} moved to ${groupDisplayOf(groupBy, board.statusById, board.peopleById, target).label}`,
            actionProps: { children: "Undo", onClick: () => onChange(issue.issue_id, undo) },
        })
    }

    if (error) return <IssueListError message={error} />
    if (isLoading) return <IssueListLoading />
    if (issues.length === 0) {
        return (
            <EmptyState
                icon={<CircleDot />}
                title="No issues yet"
                description="Create the first issue for this project."
            />
        )
    }

    return (
        <DndContext
            sensors={sensors}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onDragCancel={() => setDragged(undefined)}
        >
            <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-3 pb-3">
                {groups.map((group) => (
                    <BoardLane
                        key={group.group_id}
                        group_id={group.group_id}
                        issues={group.issues}
                        groupBy={groupBy}
                        board={board}
                        collapsed={collapsedByUser.get(group.group_id) ?? group.issues.length === 0}
                        onCollapsedChange={setCollapsed}
                    />
                ))}
            </div>
            <DragOverlay dropAnimation={null}>
                {dragged && (
                    <BoardCard issue={dragged} board={board} className="w-76 rotate-1 cursor-grabbing shadow-medium" />
                )}
            </DragOverlay>
        </DndContext>
    )
}
