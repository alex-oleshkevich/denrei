import {
    type AgentChange,
    START_BADGE,
    useAgentMotion,
    useLeaving,
    ValueSwap,
} from "@denrei/kit/components/app/agent-change"
import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import { List, ListRow } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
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
    /** What an agent just changed on this issue: an added relation rises in, a removed one fades out. */
    change?: AgentChange
}

type RelationRowProps = Pick<IssueRelationsProps, "workspace" | "statuses" | "onRemove" | "change"> & {
    kind: RelationKind
    title: string
    issue: RelatedIssue
    isLeaving: boolean
    isMobile: boolean
}

const relationKey = ({ kind, issue }: Relation) => `${kind}:${issue.issue_id}`

const RelationRow = memo(function RelationRow({
    workspace,
    statuses,
    onRemove,
    kind,
    title,
    issue,
    change,
    isLeaving,
    isMobile,
}: RelationRowProps) {
    const motion = useAgentMotion(issue.status_id, change, START_BADGE)
    const remove = kind === "duplicates" ? undefined : () => onRemove(kind, issue)
    return (
        <ListRow
            variant="inset"
            className={cn(
                "max-md:h-auto max-md:min-h-14 max-md:gap-2 max-md:py-1.5 md:@max-md/panel:h-[calc(var(--spacing-row)*1.6)]",
                isLeaving ? "change-out" : motion.className,
            )}
        >
            {!isLeaving && motion.badge}
            <Link
                to="/$workspace/issue/$key"
                params={{ workspace, key: issue.key }}
                className="press-row flex h-full min-w-0 flex-1 items-center gap-3 rounded-md outline-none last:mr-10 focus-visible:ring-2 focus-visible:ring-focus max-md:h-auto max-md:min-h-touch max-md:gap-2 max-md:last:mr-0"
            >
                <Link2 aria-hidden className="size-3.5 shrink-0 text-fg-tertiary" />
                <IssueKeyColumn issueKey={issue.key} />
                <ValueSwap value={issue.status_id} change={change}>
                    <StatusIcon status={statusOfRelated(issue, statuses)} />
                </ValueSwap>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                        className={cn(
                            "truncate font-medium text-row max-md:line-clamp-2 max-md:wrap-anywhere max-md:whitespace-normal",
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
            {remove &&
                (isMobile ? (
                    <RowMenu
                        label={`Actions for ${issue.key}`}
                        className="shrink-0"
                        getActions={() => [
                            { id: "remove", label: "Remove", icon: <X />, destructive: true, onSelect: remove },
                        ]}
                    />
                ) : (
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${issue.key} from ${title}`}
                        className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                        onClick={remove}
                    >
                        <X />
                    </Button>
                ))}
        </ListRow>
    )
})

export const IssueRelations = memo(function IssueRelations({
    actions,
    workspace,
    relations,
    statuses,
    onRemove,
    change,
}: IssueRelationsProps) {
    const isMobile = useIsMobile()
    const { items, leavingKeys } = useLeaving(relations, relationKey, change)
    const empty = items.length === 0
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
                            items
                                .filter((relation) => relation.kind === kind)
                                .map((relation) => (
                                    <RelationRow
                                        key={relation.issue.issue_id}
                                        workspace={workspace}
                                        statuses={statuses}
                                        onRemove={onRemove}
                                        kind={kind}
                                        title={title}
                                        issue={relation.issue}
                                        change={change}
                                        isLeaving={leavingKeys.has(relationKey(relation))}
                                        isMobile={isMobile}
                                    />
                                )),
                        )}
                    </List>
                )}
            </CollapsibleSection>
        </div>
    )
})
