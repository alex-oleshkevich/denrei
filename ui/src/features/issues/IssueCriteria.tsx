import { type AgentChange, ChangeItem, useLeaving } from "@denrei/kit/components/app/agent-change"
import { CollapsibleSection, labeledOnPhone } from "@denrei/kit/components/app/collapsible-section"
import { List } from "@denrei/kit/components/app/list"
import { ItemRow } from "@denrei/kit/components/app/properties"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Check, Circle, Plus, X } from "lucide-react"
import {
    cloneElement,
    memo,
    type ReactElement,
    type ReactNode,
    useCallback,
    useLayoutEffect,
    useRef,
    useState,
} from "react"
import { OVERLAY_SELECTOR } from "@/commands"
import type { CriterionStatus } from "@/commands/registry"
import { useUnsavedGuard } from "@/lib/use-unsaved-guard"

const CRITERION_MAX_LENGTH = 500

export type CriterionData = {
    criterion_id: string
    text: string
    status: CriterionStatus
    evidence_comment_id?: string | null
}

const criterionKey = (criterion: CriterionData) => criterion.criterion_id

export const CRITERION_STATUS_LABELS: Record<CriterionStatus, string> = {
    open: "Open",
    passed: "Passed",
    failed: "Failed",
}

function CriterionStatusIcon({ status }: { status: CriterionStatus }): ReactElement {
    switch (status) {
        case "open":
            return <Circle className="size-3.5 text-fg-tertiary" strokeWidth={1.75} />
        case "passed":
            return <Check className="size-4 text-hue-green-solid" strokeWidth={2.5} />
        case "failed":
            return <X className="size-4 text-error" />
    }
}

type CriterionEditProps = {
    text: string
    onSave: (text: string) => void
    onClose: (restoreFocus: boolean) => void
}

function CriterionEdit({ text, onSave, onClose }: CriterionEditProps) {
    const [value, setValue] = useState(text)
    const isFinished = useRef(false)

    const finish = (restoreFocus: boolean, save: boolean) => {
        if (isFinished.current) return
        isFinished.current = true
        const trimmed = value.trim()
        if (save && trimmed && trimmed !== text) onSave(trimmed)
        onClose(restoreFocus)
    }

    return (
        <textarea
            // biome-ignore lint/a11y/noAutofocus: the field appears on request
            autoFocus
            rows={1}
            value={value}
            maxLength={CRITERION_MAX_LENGTH}
            aria-label="Criterion text"
            onChange={(event) => setValue(event.target.value.replace(/\s*\n\s*/g, " "))}
            onBlur={() => finish(false, true)}
            onKeyDown={(event) => {
                if (event.key === "Escape") {
                    event.stopPropagation()
                    finish(true, false)
                }
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    finish(true, true)
                }
            }}
            className="field-sizing-content wrap-anywhere block w-full resize-none bg-transparent text-fg-primary outline-none"
        />
    )
}

type CriterionRowProps = {
    criterion: CriterionData
    isEditing: boolean
    commentLink: IssueCriteriaProps["commentLink"]
    onMark: IssueCriteriaProps["onMark"]
    onEditingChange: IssueCriteriaProps["onEditingChange"]
    onEdit: IssueCriteriaProps["onEdit"]
    onFocusChange: IssueCriteriaProps["onFocusChange"]
    getActions: IssueCriteriaProps["getActions"]
    change: IssueCriteriaProps["change"]
    isLeaving: boolean
}

const CriterionRow = memo(function CriterionRow({
    criterion,
    isEditing,
    commentLink,
    onMark,
    onEditingChange,
    onEdit,
    onFocusChange,
    getActions,
    change,
    isLeaving,
}: CriterionRowProps) {
    const { criterion_id, text, status, evidence_comment_id } = criterion
    const row = useRef<HTMLDivElement>(null)
    const restoreFocus = useRef(false)
    const wasEditing = useRef(false)
    const nextStatus = status === "passed" ? "open" : "passed"
    const markLabel = `Mark ${CRITERION_STATUS_LABELS[nextStatus].toLowerCase()}`

    useLayoutEffect(() => {
        if (wasEditing.current && !isEditing && restoreFocus.current) row.current?.focus()
        wasEditing.current = isEditing
    }, [isEditing])

    const menuActions = useCallback(() => getActions(criterion), [getActions, criterion])

    return (
        <ItemRow
            ref={row}
            data-criterion-id={criterion_id}
            tabIndex={0}
            change={change}
            changeValue={`${status}:${text}`}
            isLeaving={isLeaving}
            indicator={
                // Keyed by the status, so an agent's mark fills the box anew.
                <ChangeItem key={status} change={change}>
                    <CriterionStatusIcon status={status} />
                </ChangeItem>
            }
            indicatorLabel={markLabel}
            onIndicatorClick={() => onMark(criterion_id, nextStatus)}
            muted={status === "passed"}
            className="max-md:items-center max-md:[&>button]:-mx-3.5 max-md:[&>button]:size-touch"
            onFocus={(event) => {
                if (event.target === event.currentTarget) onFocusChange(criterion_id)
            }}
            onBlur={(event) => {
                if (event.target !== event.currentTarget) return
                const overlay = (event.relatedTarget as Element | null)?.closest(OVERLAY_SELECTOR)
                if (overlay && !overlay.contains(event.currentTarget)) return
                onFocusChange(undefined)
            }}
            onKeyDown={(event) => {
                if (event.target !== event.currentTarget || event.key !== "Enter") return
                event.preventDefault()
                onEditingChange(criterion_id)
            }}
            text={
                isEditing ? (
                    <CriterionEdit
                        text={text}
                        onSave={(next) => onEdit(criterion_id, next)}
                        onClose={(shouldRestoreFocus) => {
                            restoreFocus.current = shouldRestoreFocus
                            onEditingChange(undefined)
                        }}
                    />
                ) : (
                    <>
                        <span className="sr-only">{CRITERION_STATUS_LABELS[status]}: </span>
                        {evidence_comment_id && commentLink ? (
                            cloneElement(commentLink(evidence_comment_id), {
                                className:
                                    "block w-full rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus",
                                children: text,
                                "data-row-target": "",
                            } as object)
                        ) : (
                            <button
                                type="button"
                                tabIndex={-1}
                                data-row-target=""
                                onClick={() => onEditingChange(criterion_id)}
                                className="block w-full cursor-text text-left outline-none"
                            >
                                {text}
                            </button>
                        )}
                    </>
                )
            }
            meta={<RowMenu label="Criterion actions" getActions={menuActions} />}
        />
    )
})

type CriterionAddProps = { onSubmit: (text: string) => void; onClose: (restoreFocus: boolean) => void }

function CriterionAdd({ onSubmit, onClose }: CriterionAddProps) {
    const [text, setText] = useState("")
    useUnsavedGuard(!!text.trim())

    return (
        <div className="-mx-2 flex h-prop items-center gap-2.5 px-2">
            <Plus aria-hidden className="size-4 shrink-0 text-fg-tertiary" />
            <input
                // biome-ignore lint/a11y/noAutofocus: the field appears on request
                autoFocus
                value={text}
                maxLength={CRITERION_MAX_LENGTH}
                aria-label="New criterion"
                placeholder="Criterion, Enter to add"
                onChange={(event) => setText(event.target.value)}
                onBlur={() => !text.trim() && onClose(false)}
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.stopPropagation()
                        onClose(true)
                    }
                    if (event.key === "Enter" && text.trim() && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        onSubmit(text.trim())
                        setText("")
                    }
                }}
                className="min-w-0 flex-1 bg-transparent text-fg-primary text-ui outline-none placeholder:text-fg-quaternary"
            />
        </div>
    )
}

export type IssueCriteriaProps = {
    criteria: readonly CriterionData[]
    isLoadingError?: boolean
    isAdding: boolean
    editingId?: string
    /** The link to the comment that proves a criterion. Its text becomes the link's content. */
    commentLink?: (comment_id: string) => ReactElement<{ className?: string; children?: ReactNode }>
    onAddingChange: (isAdding: boolean) => void
    onEditingChange: (criterion_id: string | undefined) => void
    onAdd: (text: string) => void
    onEdit: (criterion_id: string, text: string) => void
    onMark: (criterion_id: string, status: CriterionStatus) => void
    onFocusChange: (criterion_id: string | undefined) => void
    onRetry?: () => void
    getActions: (criterion: CriterionData) => RowMenuAction[]
    /** What an agent just changed on the issue. */
    change?: AgentChange
}

export const IssueCriteria = memo(function IssueCriteria({
    criteria,
    isLoadingError = false,
    isAdding,
    editingId,
    commentLink,
    onAddingChange,
    onEditingChange,
    onAdd,
    onEdit,
    onMark,
    onFocusChange,
    onRetry,
    getActions,
    change,
}: IssueCriteriaProps) {
    const shown = useLeaving(criteria, criterionKey, change)
    const addButton = useRef<HTMLButtonElement>(null)
    const list = useRef<HTMLDivElement>(null)
    const restoreAddFocus = useRef(false)
    const lastFocusedId = useRef<string>(undefined)
    const previousIds = useRef<string[]>([])

    useLayoutEffect(() => {
        if (!isAdding && restoreAddFocus.current) addButton.current?.focus()
        restoreAddFocus.current = false
    }, [isAdding])

    useLayoutEffect(() => {
        const ids = criteria.map((criterion) => criterion.criterion_id)
        const lostId = lastFocusedId.current
        const focused = document.activeElement
        // A row that fades out still holds the focus.
        const isFocusDropped =
            !focused ||
            focused === document.body ||
            focused.closest("[data-criterion-id]")?.getAttribute("data-criterion-id") === lostId
        if (lostId && !ids.includes(lostId) && isFocusDropped) {
            const index = previousIds.current.indexOf(lostId)
            const isKept = (id: string) => ids.includes(id)
            const neighborId =
                previousIds.current.slice(index + 1).find(isKept) ??
                previousIds.current.slice(0, index).reverse().find(isKept)
            const neighbor =
                neighborId && list.current?.querySelector<HTMLElement>(`[data-criterion-id="${neighborId}"]`)
            lastFocusedId.current = undefined
            ;(neighbor || addButton.current)?.focus()
        }
        previousIds.current = ids
    }, [criteria])

    const trackFocus = useCallback(
        (criterion_id: string | undefined) => {
            if (criterion_id) lastFocusedId.current = criterion_id
            onFocusChange(criterion_id)
        },
        [onFocusChange],
    )

    const closeAdding = (restoreFocus: boolean) => {
        restoreAddFocus.current = restoreFocus
        onAddingChange(false)
    }

    if (!shown.items.length && !isAdding && !isLoadingError)
        return (
            <div className="mt-2 flex items-center gap-1 self-start max-md:-ml-3">
                <Button ref={addButton} variant="ghost" size="sm" onClick={() => onAddingChange(true)}>
                    <Plus /> Add acceptance criteria
                </Button>
            </div>
        )

    const passedCount = criteria.filter((criterion) => criterion.status === "passed").length

    return (
        <div className="mt-2">
            <CollapsibleSection
                title="Acceptance criteria"
                storageKey="denrei.issue.criteria"
                forceOpen={isAdding || editingId !== undefined}
                progress={criteria.length ? { value: passedCount, max: criteria.length } : undefined}
                actions={
                    !isLoadingError && (
                        <Button
                            ref={addButton}
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Add criterion"
                            onClick={() => onAddingChange(true)}
                            className={labeledOnPhone}
                        >
                            <Plus />
                            <span className="md:hidden">Add</span>
                        </Button>
                    )
                }
            >
                {isLoadingError ? (
                    <div className="flex items-center gap-2 text-fg-tertiary text-ui">
                        <p>Could not load the acceptance criteria.</p>
                        {onRetry && (
                            <Button variant="ghost" size="sm" onClick={onRetry}>
                                Retry
                            </Button>
                        )}
                    </div>
                ) : (
                    <>
                        <List ref={list} aria-label="Acceptance criteria">
                            {shown.items.map((criterion) => (
                                <CriterionRow
                                    key={criterion.criterion_id}
                                    criterion={criterion}
                                    isEditing={criterion.criterion_id === editingId}
                                    commentLink={commentLink}
                                    onMark={onMark}
                                    onEditingChange={onEditingChange}
                                    onEdit={onEdit}
                                    onFocusChange={trackFocus}
                                    getActions={getActions}
                                    change={change}
                                    isLeaving={shown.leavingKeys.has(criterion.criterion_id)}
                                />
                            ))}
                        </List>
                        {isAdding && <CriterionAdd onSubmit={onAdd} onClose={closeAdding} />}
                    </>
                )}
            </CollapsibleSection>
        </div>
    )
})
