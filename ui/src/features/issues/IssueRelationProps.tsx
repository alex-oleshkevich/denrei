import { Button } from "@denrei/kit/components/ui/button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@denrei/kit/components/ui/dropdown-menu"
import { Ban, Copy, Link2, Plus, ShieldAlert } from "lucide-react"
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

type AddableGroup = { kind: AddableRelationKind; addLabel: string; placeholder: string; excludedIds: string[] }

/** The relations this issue can still get; an issue is a duplicate of one other issue at most. */
function addableGroups(issue_id: string, relations: readonly Relation[]): AddableGroup[] {
    return RELATION_GROUPS.flatMap((group) => {
        if (group.kind === "duplicates") return []
        const { kind, addLabel } = group
        const related = relations.filter((relation) => relation.kind === kind)
        if (kind === "duplicate_of" && related.length > 0) return []
        return {
            kind,
            addLabel,
            placeholder: kind === "duplicate_of" ? "Mark as duplicate of…" : `${addLabel}…`,
            excludedIds: [issue_id, ...related.map(({ issue }) => issue.issue_id)],
        }
    })
}

export type IssueRelationPropsProps = {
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
    return addableGroups(issue_id, relations).map(({ kind, addLabel, placeholder, excludedIds }) => (
        <IssueRelationsPicker
            key={kind}
            workspace={workspace}
            excludedIds={excludedIds}
            placeholder={placeholder}
            open={onOpenChange ? open === kind : undefined}
            onOpenChange={onOpenChange?.(kind)}
            onSelect={(other_issue_id) => onAdd(kind, other_issue_id)}
        >
            <Button variant="ghost" size="icon-sm" title={addLabel} aria-label={addLabel}>
                {ADD_ICONS[kind]}
            </Button>
        </IssueRelationsPicker>
    ))
})

/** The phone version: one "Add relation" menu in place of the icon buttons. */
export const IssueRelationsAddMenu = memo(function IssueRelationsAddMenu({
    workspace,
    issue_id,
    relations,
    open,
    onOpenChange,
    onAdd,
}: IssueRelationPropsProps) {
    const groups = addableGroups(issue_id, relations)
    const adding = groups.find((group) => group.kind === open)
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            variant="ghost"
                            size="sm"
                            className={relations.length === 0 ? "mt-2 self-start max-md:-ml-3" : undefined}
                        />
                    }
                >
                    <Plus /> Add relation
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" landmarkLabel="Add relation">
                    {groups.map(({ kind, addLabel }) => (
                        <DropdownMenuItem key={kind} onClick={() => onOpenChange?.(kind)(true)}>
                            {addLabel}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <IssueRelationsPicker
                workspace={workspace}
                excludedIds={adding?.excludedIds ?? []}
                placeholder={adding?.placeholder ?? ""}
                title={adding?.addLabel}
                open={adding !== undefined}
                onOpenChange={adding && onOpenChange?.(adding.kind)}
                onSelect={(other_issue_id) => adding && onAdd(adding.kind, other_issue_id)}
            >
                <button type="button" hidden />
            </IssueRelationsPicker>
        </>
    )
})
