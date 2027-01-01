import { EditableText } from "@denrei/kit/components/app/editable-text"
import { RowTitleLink } from "@denrei/kit/components/app/list"
import { cn } from "@denrei/kit/lib/utils"
import { useDraggable, useDroppable } from "@dnd-kit/core"
import { Link } from "@tanstack/react-router"
import { ChevronRight, GripVertical } from "lucide-react"
import { type MouseEvent, memo, useCallback } from "react"
import { StatusIcon } from "@/features/issues"
import { PlanIssueDetails } from "./PlanIssueDetails"
import { focusHead, type GetItemCommands, PlanItemHead, PlanItemMenu } from "./PlanItemHead"
import { PLAN_TITLE_MAX_LENGTH } from "./PlanRow"
import type { PlanIssue, PlanItemChange, PlanView } from "./plans-data"

export type PlanIssueRowProps = {
    workspace: string
    issue: PlanIssue
    order: number
    /** The titles of the issues it waits for. */
    after: string
    /** The plan has a draft that a created issue can still wait for. */
    canWait?: boolean
    /** The whole plan while the row is open: its details choose among the other issues. */
    openIn?: PlanView
    dropEdge?: "before" | "after"
    onToggle: (plan_item_id: string) => void
    onChange: (plan_item_id: string, change: PlanItemChange) => unknown
    getCommands: GetItemCommands
}

/** A click on the line itself, not on a control in it or in a menu it opened. */
const isOnLine = ({ target, currentTarget }: MouseEvent) =>
    currentTarget.contains(target as Element) && !(target as Element).closest("textarea,button")

type AfterProps = { titles: string }

function After({ titles }: AfterProps) {
    return (
        <span title={`after ${titles}`} className="min-w-0 truncate text-fg-tertiary text-meta">
            after {titles}
        </span>
    )
}

export const PlanIssueRow = memo(function PlanIssueRow({
    workspace,
    issue,
    order,
    after,
    canWait,
    openIn,
    dropEdge,
    onToggle,
    onChange,
    getCommands,
}: PlanIssueRowProps) {
    const { plan_item_id, title, issue: created } = issue
    const isOpen = openIn !== undefined
    const drag = useDraggable({ id: plan_item_id, disabled: created !== null })
    const drop = useDroppable({ id: plan_item_id })
    const { setNodeRef: setDragRef } = drag
    const { setNodeRef: setDropRef } = drop
    const ref = useCallback(
        (node: HTMLElement | null) => {
            setDragRef(node)
            setDropRef(node)
        },
        [setDragRef, setDropRef],
    )
    const text = "flex min-w-0 flex-1 flex-col py-1.5 max-md:py-2.5"
    const detailsButton = (
        <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`Details of ${title}`}
            onClick={() => onToggle(plan_item_id)}
            className="press-shrink grid size-7 max-md:size-control place-items-center rounded-md text-fg-tertiary hover:bg-band hover:text-fg-primary"
        >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", isOpen && "rotate-90")} />
        </button>
    )
    const createdLine = created && (
        <>
            <span className="tabular w-5 shrink-0 py-1.5 text-center max-md:py-2.5 text-fg-tertiary">{order}</span>
            <span className="flex h-8 shrink-0 items-center gap-2 max-md:h-touch">
                <StatusIcon status={created.status} />
                <span className="text-fg-tertiary text-meta">{created.key}</span>
            </span>
            <span className={text}>
                <RowTitleLink
                    link={<Link to="/$workspace/issue/$key" params={{ workspace, key: created.key }} />}
                    className="wrap-anywhere"
                >
                    {title}
                </RowTitleLink>
                {after && <After titles={after} />}
            </span>
        </>
    )

    return (
        <div ref={ref} className={cn("relative -mx-2", drag.isDragging && "opacity-50")}>
            {dropEdge && (
                <span
                    aria-hidden
                    className={cn(
                        "pointer-events-none absolute inset-x-2 z-20 h-0.5 bg-brand",
                        dropEdge === "before" ? "-top-px" : "-bottom-px",
                    )}
                />
            )}
            {created ? (
                canWait ? (
                    <PlanItemHead
                        plan_item_id={plan_item_id}
                        getCommands={getCommands}
                        className="items-start gap-2 px-2 text-ui"
                    >
                        {createdLine}
                        <span className="relative z-[1] flex h-8 shrink-0 items-center max-md:h-touch">
                            {detailsButton}
                        </span>
                    </PlanItemHead>
                ) : (
                    <div
                        data-list-row=""
                        className="press-row relative flex items-start gap-2 rounded-lg px-2 text-ui hover:bg-hover"
                    >
                        {createdLine}
                    </div>
                )
            ) : (
                <PlanItemHead
                    plan_item_id={plan_item_id}
                    getCommands={getCommands}
                    onClick={(event: MouseEvent) => isOnLine(event) && onToggle(plan_item_id)}
                    className="items-start gap-2 px-2 text-ui"
                >
                    <button
                        type="button"
                        ref={drag.setActivatorNodeRef}
                        aria-label={`${order}. Drag to reorder ${title}`}
                        title="Drag to reorder"
                        {...drag.attributes}
                        {...drag.listeners}
                        tabIndex={-1}
                        className="tabular grid h-8 w-5 shrink-0 cursor-grab touch-none place-items-center text-fg-tertiary active:cursor-grabbing max-md:pointer-events-none max-md:h-touch"
                    >
                        <span className="group-hover/head:hidden">{order}</span>
                        <GripVertical className="hidden size-3.5 group-hover/head:block" />
                    </button>
                    <span className={text}>
                        <EditableText
                            aria-label="Issue title"
                            value={title}
                            maxLength={PLAN_TITLE_MAX_LENGTH}
                            onSave={(next) => onChange(plan_item_id, { title: next })}
                            onDone={focusHead}
                            className="-mx-1.5 -my-0.5 px-1.5 py-0.5 font-medium"
                        />
                        {after && <After titles={after} />}
                    </span>
                    <span className="flex h-8 shrink-0 items-center gap-controls-0.5 max-md:h-touch">
                        <PlanItemMenu plan_item_id={plan_item_id} itemTitle={title} getCommands={getCommands} />
                        {detailsButton}
                    </span>
                </PlanItemHead>
            )}
            {openIn && (!created || canWait) && (
                <PlanIssueDetails issue={issue} plan={openIn} onChange={(change) => onChange(plan_item_id, change)} />
            )}
        </div>
    )
})
