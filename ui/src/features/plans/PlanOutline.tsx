import { AddField } from "@denrei/kit/components/app/add-field"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { List } from "@denrei/kit/components/app/list"
import { PickerList, PickerPopover } from "@denrei/kit/components/app/pickers"
import { cn } from "@denrei/kit/lib/utils"
import {
    DndContext,
    type DragMoveEvent,
    DragOverlay,
    MeasuringStrategy,
    PointerSensor,
    pointerWithin,
    useDroppable,
    useSensor,
    useSensors,
} from "@dnd-kit/core"
import { Workflow } from "lucide-react"
import {
    type FocusEvent,
    Fragment,
    type ReactNode,
    type Ref,
    useCallback,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { OVERLAY_SELECTOR, usePageCommandContext } from "@/commands"
import { ExistingEpicPicker } from "./ExistingEpicPicker"
import { PlanEpicSection } from "./PlanEpicSection"
import { PlanIssueRow } from "./PlanIssueRow"
import type { GetItemCommands } from "./PlanItemHead"
import { PLAN_TITLE_MAX_LENGTH } from "./PlanRow"
import { type DropTarget, dropChange, issuesIn } from "./plan-order"
import type { NewPlanItem, PlanIssue, PlanItemChange, PlanView } from "./plans-data"

const DRAG_DISTANCE_PX = 5
const HALF = 0.5
const MEASURING = { droppable: { strategy: MeasuringStrategy.WhileDragging } }

const headSelector = (plan_item_id: string) => `[data-plan-item-id="${plan_item_id}"]`
const addFieldSelector = (epic_item_id: string) => `[data-plan-add="${epic_item_id}"] input`

// What Create made is only taken back by Undo.
const isCreatedInto = ({ epics, issues }: PlanView, plan_item_id: string) =>
    epics.some((epic) => epic.plan_item_id === plan_item_id && epic.epic !== null) &&
    issues.some(({ epic_item_id, issue }) => epic_item_id === plan_item_id && issue !== null)

const hasDrafts = ({ issues }: PlanView) => issues.some(({ issue }) => issue === null)

type DropZoneProps = {
    epic_item_id: string
    kind: "top" | "bottom"
    is_later: boolean
    drop: DropTarget | undefined
    className?: string
    children?: ReactNode
}

/** A place other than an issue row where an issue can be dropped. */
function DropZone({ epic_item_id, kind, is_later, drop, className, children }: DropZoneProps) {
    const target: DropTarget = { kind, epic_item_id, is_later }
    const { setNodeRef } = useDroppable({ id: `${kind}:${is_later}:${epic_item_id}`, data: target })
    const isOver = drop?.kind === kind && drop.epic_item_id === epic_item_id && drop.is_later === is_later
    return (
        <div ref={setNodeRef} className={cn("relative", className)}>
            {children}
            {isOver && (
                <span
                    aria-hidden
                    className={cn("absolute inset-x-0 h-0.5 bg-brand", kind === "top" ? "bottom-0" : "top-0")}
                />
            )}
        </div>
    )
}

export type PlanOutlineHandle = { focusNewEpic(): void }

export type PlanOutlineProps = {
    workspace: string
    plan: PlanView
    onAdd: (item: NewPlanItem) => void
    onChange: (plan_item_id: string, change: PlanItemChange) => unknown
    onRemove: (plan_item_id: string, title: string) => void
    ref?: Ref<PlanOutlineHandle>
}

export function PlanOutline({ workspace, plan, onAdd, onChange, onRemove, ref }: PlanOutlineProps) {
    const root = useRef<HTMLDivElement>(null)
    const newEpic = useRef<HTMLInputElement>(null)
    const focusNext = useRef<string>(undefined)
    const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set())
    const [focused, setFocused] = useState<{ plan_item_id: string; isInside: boolean }>()
    const [movingId, setMovingId] = useState<string>()
    const [pickingId, setPickingId] = useState<string>()
    const [draggedId, setDraggedId] = useState<string>()
    const [drop, setDrop] = useState<DropTarget>()
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }))
    const latest = useRef({ plan, onChange, onRemove })
    latest.current = { plan, onChange, onRemove }

    useImperativeHandle(ref, () => ({ focusNewEpic: () => newEpic.current?.focus() }))

    // A moved row loses focus while the browser puts it in its new place.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the changed plan is on the page
    useLayoutEffect(() => {
        if (focusNext.current) root.current?.querySelector<HTMLElement>(focusNext.current)?.focus()
        focusNext.current = undefined
    }, [plan])

    const change = useCallback(
        (plan_item_id: string, next: PlanItemChange) => latest.current.onChange(plan_item_id, next),
        [],
    )

    const toggle = useCallback((plan_item_id: string) => {
        setOpenIds((current) => {
            const next = new Set(current)
            if (!next.delete(plan_item_id)) next.add(plan_item_id)
            return next
        })
    }, [])

    const addIssue = (epic_item_id: string, title: string) =>
        onAdd({ kind: "issue", plan_item_id: crypto.randomUUID(), epic_item_id, title })

    const addFirstIssue = (title: string) => {
        const epic_item_id = crypto.randomUUID()
        focusNext.current = addFieldSelector(epic_item_id)
        onAdd({ kind: "epic", plan_item_id: epic_item_id, title: plan.title })
        addIssue(epic_item_id, title)
    }

    const getCommands = useCallback<GetItemCommands>(
        (plan_item_id) => {
            const { plan, onRemove } = latest.current
            const issue = plan.issues.find((item) => item.plan_item_id === plan_item_id)
            const epic = plan.epics.find((item) => item.plan_item_id === plan_item_id)
            const item = issue ?? epic
            if (!item || isCreatedInto(plan, plan_item_id)) return undefined
            if (issue?.issue) return hasDrafts(plan) ? { toggle: () => toggle(plan_item_id) } : undefined

            const siblings = issue ? issuesIn(plan, issue.epic_item_id, issue.is_later) : plan.epics
            const index = siblings.findIndex((sibling) => sibling.plan_item_id === plan_item_id)
            const moveTo = (next: PlanItemChange) => {
                focusNext.current = headSelector(plan_item_id)
                change(plan_item_id, next)
            }

            return {
                isFirst: index === 0,
                isLast: index === siblings.length - 1,
                isLater: issue?.is_later,
                toggle: issue && (() => toggle(plan_item_id)),
                move: (offset) => moveTo({ position: index + offset }),
                moveToEpic: issue && plan.epics.length > 1 ? () => setMovingId(plan_item_id) : undefined,
                setLater: (is_later) => moveTo({ is_later }),
                pickEpic: epic && (() => setPickingId(plan_item_id)),
                dropEpic: epic?.epic ? () => moveTo({ epic_id: null }) : undefined,
                remove: () => {
                    const heads = [...(root.current?.querySelectorAll<HTMLElement>("[data-plan-item-id]") ?? [])]
                    const ids = heads.map((head) => head.dataset.planItemId ?? "")
                    const goes = (id: string) =>
                        id === plan_item_id ||
                        plan.issues.some((other) => other.plan_item_id === id && other.epic_item_id === plan_item_id)
                    const at = ids.indexOf(plan_item_id)
                    const neighbor = ids.slice(at).find((id) => !goes(id)) ?? ids[at - 1]
                    if (neighbor) focusNext.current = headSelector(neighbor)
                    onRemove(plan_item_id, item.title)
                },
            }
        },
        [change, toggle],
    )

    const focusedCommands = focused && getCommands(focused.plan_item_id)
    usePageCommandContext({ planItem: focusedCommands && { ...focusedCommands, isFocusInside: focused.isInside } })

    const trackFocus = ({ target }: FocusEvent<HTMLElement>) => {
        const head = target.closest<HTMLElement>("[data-plan-item-id]")
        const plan_item_id = head?.dataset.planItemId
        setFocused(plan_item_id ? { plan_item_id, isInside: head !== target } : undefined)
    }
    const trackBlur = (event: FocusEvent<HTMLElement>) => {
        // A menu, a picker or ⌘K keeps the row that opened it.
        if (!event.relatedTarget?.closest(OVERLAY_SELECTOR)) setFocused(undefined)
    }

    const dropAt = ({ over, activatorEvent, delta }: DragMoveEvent): DropTarget | undefined => {
        if (!over) return undefined
        if (over.data.current?.kind) return over.data.current as DropTarget
        const offset = (activatorEvent as PointerEvent).clientY + delta.y - over.rect.top
        const edge = offset < over.rect.height * HALF ? "before" : "after"
        return { kind: "issue", plan_item_id: String(over.id), edge }
    }
    const onDragMove = (event: DragMoveEvent) => {
        const next = dropAt(event)
        const isMove = next && dropChange(plan, String(event.active.id), next) !== undefined
        setDrop((current) => {
            const shown = isMove ? next : undefined
            return JSON.stringify(current) === JSON.stringify(shown) ? current : shown
        })
    }
    const endDrag = () => {
        setDraggedId(undefined)
        setDrop(undefined)
    }
    const onDragEnd = (event: DragMoveEvent) => {
        const target = dropAt(event)
        const id = String(event.active.id)
        const next = target && dropChange(plan, id, target)
        if (next) change(id, next)
        endDrag()
    }

    const titleOf = (id: string) => plan.issues.find(({ plan_item_id }) => plan_item_id === id)?.title

    const canWait = hasDrafts(plan)
    const issueRow = (issue: PlanIssue, index: number) => (
        <PlanIssueRow
            key={issue.plan_item_id}
            workspace={workspace}
            issue={issue}
            order={index + 1}
            after={issue.blocked_by.map(titleOf).filter(Boolean).join(", ")}
            canWait={canWait}
            openIn={openIds.has(issue.plan_item_id) ? plan : undefined}
            dropEdge={drop?.kind === "issue" && drop.plan_item_id === issue.plan_item_id ? drop.edge : undefined}
            onToggle={toggle}
            onChange={change}
            getCommands={getCommands}
        />
    )

    // One flat keyed list, so a row that changes epics keeps its state.
    const rows = plan.epics.flatMap((epic) => {
        const { plan_item_id } = epic
        const now = issuesIn(plan, plan_item_id, false)
        const later = issuesIn(plan, plan_item_id, true)
        const zone = { epic_item_id: plan_item_id, drop }
        return [
            <DropZone key={plan_item_id} {...zone} kind="top" is_later={false} className="pt-8">
                <PlanEpicSection
                    workspace={workspace}
                    epic={epic}
                    isReadOnly={isCreatedInto(plan, plan_item_id)}
                    onChange={change}
                    getCommands={getCommands}
                />
            </DropZone>,
            <h4 key={`now:${plan_item_id}`} className="pt-3 pb-1 font-medium text-fg-tertiary text-meta">
                Now
            </h4>,
            ...now.map(issueRow),
            <DropZone key={`add:${plan_item_id}`} {...zone} kind="bottom" is_later={false}>
                <div data-plan-add={plan_item_id}>
                    <AddField
                        label="Add an issue"
                        maxLength={PLAN_TITLE_MAX_LENGTH}
                        onAdd={(title) => addIssue(plan_item_id, title)}
                        className="-mx-2 gap-2.5 px-2.5"
                    />
                </div>
            </DropZone>,
            later.length > 0 ? (
                <DropZone key={`later:${plan_item_id}`} {...zone} kind="top" is_later className="pt-3 pb-1">
                    <h4 className="font-medium text-fg-tertiary text-meta">Later</h4>
                </DropZone>
            ) : (
                <Fragment key={`later:${plan_item_id}`}>
                    {draggedId && (
                        // It lies in the gap below the epic, so the rows stay still when a drag starts.
                        <DropZone {...zone} kind="top" is_later className="-mb-8 h-8 pt-2">
                            <span className="font-medium text-fg-tertiary text-meta">Later</span>
                        </DropZone>
                    )}
                </Fragment>
            ),
            ...later.map(issueRow),
        ]
    })

    const moving = plan.issues.find(({ plan_item_id }) => plan_item_id === movingId)

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            measuring={MEASURING}
            onDragStart={({ active }) => setDraggedId(String(active.id))}
            onDragMove={onDragMove}
            onDragEnd={onDragEnd}
            onDragCancel={endDrag}
        >
            <div ref={root} className="doc-column pb-24">
                {plan.epics.length === 0 && (
                    <EmptyState
                        icon={<Workflow />}
                        title="This plan is empty"
                        description="Describe the feature in the chat, or add the first issue yourself."
                    />
                )}
                <List aria-label="Plan" onFocus={trackFocus} onBlur={trackBlur}>
                    {rows}
                </List>
                {plan.epics.length === 0 && (
                    <AddField
                        label="Add an issue"
                        maxLength={PLAN_TITLE_MAX_LENGTH}
                        onAdd={addFirstIssue}
                        className="-mx-2 gap-2.5 px-2.5"
                    />
                )}
                <AddField
                    ref={newEpic}
                    label="Add an epic"
                    maxLength={PLAN_TITLE_MAX_LENGTH}
                    onAdd={(title) => onAdd({ kind: "epic", plan_item_id: crypto.randomUUID(), title })}
                    className={cn("-mx-2 gap-2.5 px-2.5", plan.epics.length > 0 && "mt-8")}
                />
            </div>
            <ExistingEpicPicker
                workspace={workspace}
                open={pickingId !== undefined}
                onOpenChange={(isOpen) => !isOpen && setPickingId(undefined)}
                projectId={plan.project?.project_id}
                usedIds={new Set(plan.epics.flatMap(({ epic }) => epic?.epic_id ?? []))}
                onPick={(epic_id) => {
                    setPickingId(undefined)
                    if (!pickingId) return
                    focusNext.current = headSelector(pickingId)
                    change(pickingId, { epic_id })
                }}
            />
            <PickerPopover
                open={moving !== undefined}
                onOpenChange={(isOpen) => !isOpen && setMovingId(undefined)}
                title="Move to epic"
            >
                <PickerList
                    options={plan.epics.map((epic) => ({ value: epic.plan_item_id, label: epic.title }))}
                    isSelected={(id) => id === moving?.epic_item_id}
                    onSelect={(epic_item_id) => {
                        setMovingId(undefined)
                        if (!moving || epic_item_id === moving.epic_item_id) return
                        focusNext.current = headSelector(moving.plan_item_id)
                        change(moving.plan_item_id, { epic_item_id })
                    }}
                    placeholder="Move to epic…"
                />
            </PickerPopover>
            <DragOverlay dropAnimation={null}>
                {draggedId && (
                    <span className="flex w-fit max-w-80 translate-x-8 translate-y-8 rounded-md bg-band px-2 py-1 text-fg-primary text-ui shadow-medium">
                        <span className="truncate">{titleOf(draggedId)}</span>
                    </span>
                )}
            </DragOverlay>
        </DndContext>
    )
}
