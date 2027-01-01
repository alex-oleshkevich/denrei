import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { memo, useCallback } from "react"
import { useAgentChange } from "@/lib/live"
import { IssueRelationProps, IssueRelationsAddMenu } from "./IssueRelationProps"
import { IssueRelations, type IssueRelationsProps } from "./IssueRelations"
import { reportIssueError } from "./issue-format"
import { type AddableRelationKind, type RelatedIssue, useIssueRelations } from "./relations-data"
import { SectionStatus } from "./SectionStatus"
import { type PickerStore, usePickerOpen } from "./use-issue-properties"

type SectionProps = Pick<IssueRelationsProps, "workspace" | "statuses"> & {
    project_id: string
    issue_id: string
    pickers: PickerStore
}

export const IssueRelationsSection = memo(function IssueRelationsSection({
    workspace,
    project_id,
    issue_id,
    statuses,
    pickers,
}: SectionProps) {
    const { open, openChange } = usePickerOpen(pickers)
    const isMobile = useIsMobile()
    const change = useAgentChange("issue_relations", issue_id)
    const { relations, isLoading, hasError, retry, add, remove } = useIssueRelations(workspace, project_id, issue_id)
    const onRemove = useCallback(
        (kind: AddableRelationKind, other: RelatedIssue) =>
            remove(kind, other.issue_id).then(
                () =>
                    toast.add({
                        title: `${other.key} removed`,
                        actionProps: {
                            children: "Undo",
                            onClick: () => add(kind, other.issue_id).catch((failure) => reportIssueError(failure)),
                        },
                    }),
                (failure) => reportIssueError(failure),
            ),
        [add, remove],
    )
    const onAdd = useCallback(
        (kind: AddableRelationKind, other_issue_id: string) =>
            add(kind, other_issue_id).catch((failure) => reportIssueError(failure)),
        [add],
    )

    const AddRelations = isMobile ? IssueRelationsAddMenu : IssueRelationProps
    return (
        <>
            <SectionStatus label="relations" isLoading={isLoading} hasError={hasError} onRetry={retry} />
            <IssueRelations
                workspace={workspace}
                relations={relations}
                statuses={statuses}
                onRemove={onRemove}
                change={change}
                actions={
                    <AddRelations
                        workspace={workspace}
                        issue_id={issue_id}
                        relations={relations}
                        open={open}
                        onOpenChange={openChange}
                        onAdd={onAdd}
                    />
                }
            />
        </>
    )
})
