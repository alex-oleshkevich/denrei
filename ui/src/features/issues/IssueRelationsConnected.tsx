import { toast } from "@denrei/kit/components/ui/toast"
import { memo, useCallback } from "react"
import { IssueRelationProps, type IssueRelationPropsProps } from "./IssueRelationProps"
import { IssueRelations } from "./IssueRelations"
import { type AddableRelationKind, type RelatedIssue, useIssueRelations } from "./relations-data"

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

type RelationsScope = { workspace: string; project_id: string; issue_id: string }
type SectionProps = RelationsScope & Pick<IssueRelationPropsProps, "statuses">

export const IssueRelationsSection = memo(function IssueRelationsSection({
    workspace,
    project_id,
    issue_id,
    statuses,
}: SectionProps) {
    const { relations, add, remove } = useIssueRelations(workspace, project_id, issue_id)
    const onRemove = useCallback(
        (kind: AddableRelationKind, other: RelatedIssue) =>
            remove(kind, other.issue_id).then(
                () =>
                    toast.add({
                        title: `${other.key} removed`,
                        actionProps: {
                            children: "Undo",
                            onClick: () => add(kind, other.issue_id).catch(reportFailure),
                        },
                    }),
                reportFailure,
            ),
        [add, remove],
    )
    return <IssueRelations workspace={workspace} relations={relations} statuses={statuses} onRemove={onRemove} />
})

type AsideProps = RelationsScope &
    Pick<IssueRelationPropsProps, "projectKey" | "issues" | "statuses" | "duplicateOpen" | "onDuplicateOpenChange">

export const IssueRelationsAside = memo(function IssueRelationsAside({ project_id, ...props }: AsideProps) {
    const { relations, add } = useIssueRelations(props.workspace, project_id, props.issue_id)
    const onAdd = useCallback(
        (kind: AddableRelationKind, other_issue_id: string) => add(kind, other_issue_id).catch(reportFailure),
        [add],
    )
    return <IssueRelationProps {...props} relations={relations} onAdd={onAdd} />
})
