import { CollapsibleSection, labeledOnPhone } from "@denrei/kit/components/app/collapsible-section"
import { List, ListRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Link2, X } from "lucide-react"
import { memo, type ReactNode } from "react"
import { IssueKeyColumn } from "./IssueRow"
import { StatusIcon, type StatusIconData } from "./issue-icons"
import { CLOSED_CATEGORIES, type StatusData } from "./issues-data"
import {
    type AddableRelationKind,
    RELATION_GROUPS,
    type RelatedIssue,
    type Relation,
    type RelationKind,
} from "./relations-data"

export const isClosedRelation = ({ category, deleted_at }: RelatedIssue) =>
    CLOSED_CATEGORIES.includes(category) || deleted_at !== null

function statusOfRelated(issue: RelatedIssue, statuses: readonly StatusData[]): StatusIconData {
    return (
        statuses.find((status) => status.status_id === issue.status_id) ?? {
            name: issue.category,
            category: issue.category,
        }
    )
}

export type IssueRelationsProps = {
    actions?: ReactNode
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
        <ListRow variant="inset" className="@max-md/panel:h-[calc(var(--spacing-row)*1.6)]">
            <Link
                to="/$workspace/issue/$key"
                params={{ workspace, key: issue.key }}
                className="press-row flex h-full min-w-0 flex-1 items-center gap-3 rounded-md outline-none last:mr-10 focus-visible:ring-2 focus-visible:ring-focus"
            >
                <Link2 aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
                <IssueKeyColumn issueKey={issue.key} />
                <StatusIcon status={statusOfRelated(issue, statuses)} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                        className={cn(
                            "truncate font-medium text-row",
                            isClosedRelation(issue) ? "text-fg-tertiary" : "text-fg-primary",
                        )}
                    >
                        {issue.title}
                    </span>
                    <span className="@max-md/panel:flex hidden justify-between text-fg-tertiary text-meta">
                        <span className="tabular tracking-[-0.02em]">{issue.key}</span>
                        {title}
                    </span>
                </span>
                <RowColumn priority={1}>
                    <span className="shrink-0 text-fg-tertiary text-meta">{title}</span>
                </RowColumn>
            </Link>
            {kind !== "duplicates" && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${issue.key} from ${title}`}
                    className={cn(
                        "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 max-md:opacity-100",
                        labeledOnPhone,
                    )}
                    onClick={() => onRemove(kind, issue)}
                >
                    <X />
                    <span className="md:hidden">Remove</span>
                </Button>
            )}
        </ListRow>
    )
})

export const IssueRelations = memo(function IssueRelations({
    actions,
    workspace,
    relations,
    statuses,
    onRemove,
}: IssueRelationsProps) {
    const isMobile = useIsMobile()
    const empty = relations.length === 0
    if (empty && (isMobile || !actions)) return actions ?? null

    return (
        <div className={empty ? "mt-2" : "mt-5"}>
            <CollapsibleSection
                title={empty ? "Add relation" : "Relations"}
                storageKey="denrei.issue.relations"
                actions={actions}
            >
                {empty ? null : (
                    <List aria-label="Relations">
                        {RELATION_GROUPS.map(({ kind, title }) =>
                            relations
                                .filter((relation) => relation.kind === kind)
                                .map(({ issue }) => (
                                    <RelationRow
                                        key={issue.issue_id}
                                        workspace={workspace}
                                        statuses={statuses}
                                        onRemove={onRemove}
                                        kind={kind}
                                        title={title}
                                        issue={issue}
                                    />
                                )),
                        )}
                    </List>
                )}
            </CollapsibleSection>
        </div>
    )
})
