import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Link } from "@tanstack/react-router"
import { Ban, Copy, Link2, ShieldAlert } from "lucide-react"
import { memo, type ReactNode } from "react"
import { IssuePicker } from "./IssuePicker"
import { statusOfRelated } from "./IssueRelations"
import { StatusIcon } from "./issue-icons"
import type { IssueData, StatusData } from "./issues-data"
import { type AddableRelationKind, RELATION_GROUPS, type Relation } from "./relations-data"

const ADD_ICONS: Record<AddableRelationKind, ReactNode> = {
    blocked_by: <ShieldAlert />,
    blocks: <Ban />,
    related: <Link2 />,
    duplicate_of: <Copy />,
}

export type IssueRelationPropsProps = {
    workspace: string
    projectKey: string
    issue_id: string
    issues: readonly IssueData[]
    statuses: readonly StatusData[]
    relations: readonly Relation[]
    duplicateOpen?: boolean
    onDuplicateOpenChange?: (isOpen: boolean) => void
    onAdd: (kind: AddableRelationKind, other_issue_id: string) => void
}

export const IssueRelationProps = memo(function IssueRelationProps({
    workspace,
    projectKey,
    issue_id,
    issues,
    statuses,
    relations,
    duplicateOpen,
    onDuplicateOpenChange,
    onAdd,
}: IssueRelationPropsProps) {
    return RELATION_GROUPS.map((relationGroup) => {
        const { kind, title } = relationGroup
        const group = relations.filter((relation) => relation.kind === kind)
        if (kind === "duplicates" && group.length === 0) return null
        return (
            <PropGroup key={kind} title={title}>
                {group.map(({ issue }) => (
                    <PropRow
                        key={issue.issue_id}
                        icon={<StatusIcon status={statusOfRelated(issue, statuses)} />}
                        render={<Link to="/$workspace/issue/$key" params={{ workspace, key: issue.key }} />}
                    >
                        <span className="mr-2 text-fg-tertiary tabular-nums">{issue.key}</span>
                        {issue.title}
                    </PropRow>
                ))}
                {relationGroup.kind !== "duplicates" &&
                    !(relationGroup.kind === "duplicate_of" && group.length > 0) && (
                        <IssuePicker
                            projectKey={projectKey}
                            issues={issues}
                            excludedIds={[issue_id, ...group.map(({ issue }) => issue.issue_id)]}
                            placeholder={
                                relationGroup.kind === "duplicate_of"
                                    ? "Mark as duplicate of…"
                                    : `${relationGroup.addLabel}…`
                            }
                            open={relationGroup.kind === "duplicate_of" ? duplicateOpen : undefined}
                            onOpenChange={relationGroup.kind === "duplicate_of" ? onDuplicateOpenChange : undefined}
                            onSelect={(other_issue_id) => other_issue_id && onAdd(relationGroup.kind, other_issue_id)}
                        >
                            <PropRow icon={ADD_ICONS[relationGroup.kind]}>
                                <span className="text-fg-tertiary">{relationGroup.addLabel}</span>
                            </PropRow>
                        </IssuePicker>
                    )}
            </PropGroup>
        )
    })
})
