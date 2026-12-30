import { toast } from "@denrei/kit/components/ui/toast"
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react"
import { type CommandContext, commandActions, usePageCommandContext } from "@/commands"
import type { CriterionStatus } from "@/commands/registry"
import type { EvidenceSources } from "./CriterionEvidence"
import { useIssueCriteria } from "./criteria-data"
import { type CriterionData, IssueCriteria } from "./IssueCriteria"
import { issueErrorMessage } from "./issue-format"

const CRITERION_COMMAND_IDS = [
    "criterion-mark-passed",
    "criterion-mark-failed",
    "criterion-mark-open",
    "criterion-edit",
    "criterion-move-up",
    "criterion-move-down",
    "criterion-delete",
]

type CriterionContext = NonNullable<CommandContext["criterion"]>

const reportFailure = (failure: unknown) => toast.add({ title: issueErrorMessage(failure), type: "error" })

type CriterionCommandsProps = { criterion: CriterionContext }

function CriterionCommands({ criterion }: CriterionCommandsProps) {
    usePageCommandContext({ criterion })
    return null
}

export type IssueCriteriaConnectedProps = {
    workspace: string
    project_id: string
    issue_id: string
    isAdding: boolean
    sources?: EvidenceSources
    onAddingChange: (isAdding: boolean) => void
}

export const IssueCriteriaConnected = memo(function IssueCriteriaConnected({
    workspace,
    project_id,
    issue_id,
    isAdding,
    sources,
    onAddingChange,
}: IssueCriteriaConnectedProps) {
    const { criteria, isReady, isLoadingError, add, change, remove, retry } = useIssueCriteria(
        workspace,
        project_id,
        issue_id,
    )
    const [editingId, setEditingId] = useState<string>()
    const [focusedId, setFocusedId] = useState<string>()
    const criteriaRef = useRef(criteria)
    criteriaRef.current = criteria
    const refocusId = useRef<string>(undefined)

    useLayoutEffect(() => {
        if (!criteria.some((criterion) => criterion.criterion_id === refocusId.current)) return
        document.querySelector<HTMLElement>(`[data-criterion-id="${refocusId.current}"]`)?.focus()
        refocusId.current = undefined
    }, [criteria])

    const onAdd = useCallback((text: string) => add(text).catch(reportFailure), [add])
    const onEdit = useCallback(
        (criterion_id: string, text: string) => change(criterion_id, { text }).catch(reportFailure),
        [change],
    )
    const onMark = useCallback(
        (criterion_id: string, status: CriterionStatus) => change(criterion_id, { status }).catch(reportFailure),
        [change],
    )
    const onMove = useCallback(
        (criterion_id: string, position: number) => {
            refocusId.current = criterion_id
            change(criterion_id, { position }).catch((failure) => {
                refocusId.current = undefined
                reportFailure(failure)
            })
        },
        [change],
    )
    const onRemove = useCallback(
        (criterion: CriterionData, position: number) => {
            refocusId.current = criterion.criterion_id
            remove(criterion.criterion_id).then(() => {
                refocusId.current = undefined
                toast.add({
                    title: "Criterion deleted",
                    actionProps: {
                        children: "Undo",
                        onClick: () => {
                            // The rest also holds the evidence.
                            const { criterion_id: _, text, ...kept } = criterion
                            add(text, { ...kept, position }).catch(reportFailure)
                        },
                    },
                })
            }, reportFailure)
        },
        [add, remove],
    )

    const contextOf = useCallback(
        ({ criterion_id, status }: CriterionData): CriterionContext => {
            const index = criteriaRef.current.findIndex((criterion) => criterion.criterion_id === criterion_id)
            const criterion = criteriaRef.current[index] as CriterionData
            return {
                status,
                isFirst: index === 0,
                isLast: index === criteriaRef.current.length - 1,
                mark: (next) => onMark(criterion_id, next),
                edit: () => setEditingId(criterion_id),
                move: (offset) => onMove(criterion_id, index + offset),
                remove: () => onRemove(criterion, index),
            }
        },
        [onMark, onMove, onRemove],
    )
    const getActions = useCallback(
        (criterion: CriterionData) => commandActions(CRITERION_COMMAND_IDS, { criterion: contextOf(criterion) }),
        [contextOf],
    )

    const focusedIndex = criteria.findIndex((criterion) => criterion.criterion_id === focusedId)
    const focused = criteria[focusedIndex]

    if (!isReady && !isLoadingError) return null

    return (
        <>
            {focused && focused.criterion_id !== editingId && <CriterionCommands criterion={contextOf(focused)} />}
            <IssueCriteria
                criteria={criteria}
                isLoadingError={isLoadingError}
                isAdding={isAdding}
                editingId={editingId}
                sources={sources}
                onAddingChange={onAddingChange}
                onEditingChange={setEditingId}
                onAdd={onAdd}
                onEdit={onEdit}
                onMark={onMark}
                onFocusChange={setFocusedId}
                onRetry={retry}
                getActions={getActions}
            />
        </>
    )
})
