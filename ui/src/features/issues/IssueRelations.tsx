import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { List, ListRow } from "@denrei/kit/components/app/list"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { X } from "lucide-react"
import { memo } from "react"
import { StatusIcon, type StatusIconData } from "./issue-icons"
import type { StatusCategory, StatusData } from "./issues-data"
import {
    type AddableRelationKind,
    RELATION_GROUPS,
    type RelatedIssue,
    type Relation,
    type RelationKind,
} from "./relations-data"

const CLOSED_CATEGORIES: readonly StatusCategory[] = ["completed", "canceled", "duplicate"]

export const isClosedRelation = ({ category, deleted_at }: RelatedIssue) =>
    CLOSED_CATEGORIES.includes(category) || deleted_at !== null

export function statusOfRelated(issue: RelatedIssue, statuses: readonly StatusData[]): StatusIconData {
    return (
        statuses.find((status) => status.status_id === issue.status_id) ?? {
            name: issue.category,
            category: issue.category,
        }
    )
}

export type IssueRelationsProps = {
    workspace: string
    relations: readonly Relation[]
    statuses: readonly StatusData[]
    onRemove: (kind: AddableRelationKind, issue: RelatedIssue) => void
}

type RelationRowProps = Pick<IssueRelationsProps, "workspace" | "statuses" | "onRemove"> & {
    kind: RelationKind
    title: string
    issue: RelatedIssue
}

const RelationRow = memo(function RelationRow({ workspace, statuses, onRemove, kind, title, issue }: RelationRowProps) {
    return (
        <ListRow className="-ml-4">
            <StatusIcon status={statusOfRelated(issue, statuses)} />
            <Link
                to="/$workspace/issue/$key"
                params={{ workspace, key: issue.key }}
                className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
                <span className="shrink-0 text-fg-tertiary tabular-nums">{issue.key}</span>
                <span
                    className={cn(
                        "min-w-0 truncate",
                        isClosedRelation(issue) ? "text-fg-tertiary" : "text-fg-secondary",
                    )}
                >
                    {issue.title}
                </span>
            </Link>
            {kind !== "duplicates" && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${issue.key} from ${title}`}
                    className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                    onClick={() => onRemove(kind, issue)}
                >
                    <X />
                </Button>
            )}
        </ListRow>
    )
})

export const IssueRelations = memo(function IssueRelations({
    workspace,
    relations,
    statuses,
    onRemove,
}: IssueRelationsProps) {
    if (relations.length === 0) return null

    return (
        <div className="mt-6">
            <CollapsibleSection title="Relations" storageKey="denrei.issue.relations">
                {RELATION_GROUPS.map(({ kind, title }) => {
                    const group = relations.filter((relation) => relation.kind === kind)
                    return (
                        group.length > 0 && (
                            <div key={kind} className="mt-1 first:mt-0">
                                <div className="flex h-prop items-center text-fg-tertiary text-meta">{title}</div>
                                <List aria-label={title}>
                                    {group.map(({ issue }) => (
                                        <RelationRow
                                            key={issue.issue_id}
                                            workspace={workspace}
                                            statuses={statuses}
                                            onRemove={onRemove}
                                            kind={kind}
                                            title={title}
                                            issue={issue}
                                        />
                                    ))}
                                </List>
                            </div>
                        )
                    )
                })}
            </CollapsibleSection>
        </div>
    )
})
