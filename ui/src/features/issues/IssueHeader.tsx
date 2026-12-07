import { Breadcrumb, ViewHeader } from "@denrei/kit/components/app/chrome"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { ArrowDown, ArrowUp } from "lucide-react"
import { memo, type ReactNode, useMemo } from "react"
import { StatusIcon, type StatusIconData } from "./issue-icons"

export type IssueHeaderProps = {
    workspace: string
    projectKey: string
    projectName: string
    issueKey: string
    parentKey?: string
    title?: string
    status?: StatusIconData
    previousKey?: string
    nextKey?: string
    onAddSubIssue?: () => void
    onDelete?: () => void
}

export const IssueHeader = memo(function IssueHeader({
    workspace,
    projectKey,
    projectName,
    issueKey,
    parentKey,
    title,
    status,
    previousKey,
    nextKey,
    onAddSubIssue,
    onDelete,
}: IssueHeaderProps) {
    const crumbs = useMemo(
        () => [
            {
                id: projectKey,
                label: projectName,
                render: (
                    <Link
                        to="/$workspace/projects/$key/$section"
                        params={{ workspace, key: projectKey, section: "issues" }}
                    />
                ),
            },
            ...(parentKey
                ? [
                      {
                          id: parentKey,
                          label: <span className="tabular whitespace-nowrap">{parentKey}</span>,
                          render: <Link to="/$workspace/issue/$key" params={{ workspace, key: parentKey }} />,
                      },
                  ]
                : []),
            {
                id: issueKey,
                icon: status && <StatusIcon status={status} />,
                label: (
                    <>
                        <span className="tabular mr-1.5 whitespace-nowrap text-fg-secondary">{issueKey}</span>
                        {title}
                    </>
                ),
            },
        ],
        [workspace, projectKey, projectName, issueKey, parentKey, title, status],
    )
    const getActions = (): RowMenuAction[] => [
        { id: "copy-id", label: "Copy ID", onSelect: () => void copyToClipboard(issueKey, "issue ID") },
        {
            id: "copy-link",
            label: "Copy link",
            onSelect: () => void copyToClipboard(`${location.origin}/${workspace}/issue/${issueKey}`, "issue link"),
        },
        { id: "add-sub-issue", label: "Add sub-issue…", onSelect: () => onAddSubIssue?.() },
        { type: "separator", id: "delete-separator" },
        { id: "delete", label: "Delete", destructive: true, onSelect: () => onDelete?.() },
    ]

    return (
        <ViewHeader
            title={
                <>
                    <Breadcrumb items={crumbs} />
                    {onDelete && <RowMenu getActions={getActions} label="Issue actions" />}
                </>
            }
            actions={
                <>
                    <NeighborLink workspace={workspace} issueKey={previousKey} label="Previous issue">
                        <ArrowUp />
                    </NeighborLink>
                    <NeighborLink workspace={workspace} issueKey={nextKey} label="Next issue">
                        <ArrowDown />
                    </NeighborLink>
                </>
            }
        />
    )
})

type NeighborLinkProps = { workspace: string; issueKey?: string; label: string; children: ReactNode }

function NeighborLink({ workspace, issueKey, label, children }: NeighborLinkProps) {
    if (!issueKey) return null
    return (
        <Link
            to="/$workspace/issue/$key"
            params={{ workspace, key: issueKey }}
            aria-label={label}
            title={label}
            className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "text-fg-tertiary hover:text-fg-primary",
            )}
        >
            {children}
        </Link>
    )
}
