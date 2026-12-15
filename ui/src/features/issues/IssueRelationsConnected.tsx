import { toast } from "@denrei/kit/components/ui/toast"
import { memo, useCallback } from "react"
import { IssueRelationProps, type IssueRelationPropsProps } from "./IssueRelationProps"
import { IssueRelations } from "./IssueRelations"
import { reportIssueError } from "./issue-format"
import { type AddableRelationKind, type RelatedIssue, useIssueRelations } from "./relations-data"
import { SectionStatus } from "./SectionStatus"

type RelationsScope = { workspace: string; project_id: string; issue_id: string }
type SectionProps = RelationsScope & Pick<IssueRelationPropsProps, "statuses">

export const IssueRelationsSection = memo(function IssueRelationsSection({
    workspace,
    project_id,
    issue_id,
    statuses,
}: SectionProps) {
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
    return (
        <>
            <SectionStatus label="relations" isLoading={isLoading} hasError={hasError} onRetry={retry} />
            <IssueRelations workspace={workspace} relations={relations} statuses={statuses} onRemove={onRemove} />
        </>
    )
})

type AsideProps = RelationsScope & Pick<IssueRelationPropsProps, "statuses" | "open" | "onOpenChange">

export const IssueRelationsAside = memo(function IssueRelationsAside({ project_id, ...props }: AsideProps) {
    const { relations, add } = useIssueRelations(props.workspace, project_id, props.issue_id)
    const onAdd = useCallback(
        (kind: AddableRelationKind, other_issue_id: string) =>
            add(kind, other_issue_id).catch((failure) => reportIssueError(failure)),
        [add],
    )
    return <IssueRelationProps {...props} relations={relations} onAdd={onAdd} />
})
