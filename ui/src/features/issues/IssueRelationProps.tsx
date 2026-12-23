import { Button } from "@denrei/kit/components/ui/button"
import { Ban, Copy, Link2, ShieldAlert } from "lucide-react"
import { memo, type ReactNode } from "react"
import { IssueRelationsPicker } from "./IssueRelationsPicker"
import { type AddableRelationKind, RELATION_GROUPS, type Relation } from "./relations-data"
import type { PropertyPicker } from "./use-issue-properties"

const ADD_ICONS: Record<AddableRelationKind, ReactNode> = {
    blocked_by: <ShieldAlert />,
    blocks: <Ban />,
    related: <Link2 />,
    duplicate_of: <Copy />,
}

type IssueRelationPropsProps = {
    workspace: string
    issue_id: string
    relations: readonly Relation[]
    open?: PropertyPicker | null
    onOpenChange?: (picker: PropertyPicker) => (next: boolean) => void
    onAdd: (kind: AddableRelationKind, other_issue_id: string) => void
}

export const IssueRelationProps = memo(function IssueRelationProps({
    workspace,
    issue_id,
    relations,
    open,
    onOpenChange,
    onAdd,
}: IssueRelationPropsProps) {
    return RELATION_GROUPS.map((relationGroup) => {
        if (relationGroup.kind === "duplicates") return null
        const { kind, addLabel } = relationGroup
        const group = relations.filter((relation) => relation.kind === kind)
        if (kind === "duplicate_of" && group.length > 0) return null
        return (
            <IssueRelationsPicker
                key={kind}
                workspace={workspace}
                excludedIds={[issue_id, ...group.map(({ issue }) => issue.issue_id)]}
                placeholder={kind === "duplicate_of" ? "Mark as duplicate of…" : `${addLabel}…`}
                open={onOpenChange ? open === kind : undefined}
                onOpenChange={onOpenChange?.(kind)}
                onSelect={(other_issue_id) => onAdd(kind, other_issue_id)}
            >
                <Button variant="ghost" size="icon-sm" title={addLabel} aria-label={addLabel}>
                    {ADD_ICONS[kind]}
                </Button>
            </IssueRelationsPicker>
        )
    })
})
