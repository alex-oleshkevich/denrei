import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { ArrowDown, ArrowUp } from "lucide-react"
import { memo, type ReactNode, useMemo } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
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
    getActions: () => readonly RowMenuAction[]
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
    getActions,
}: IssueHeaderProps) {
    const crumbs = useMemo(() => {
        const projectLink = (
            <Link to="/$workspace/projects/$key/$section" params={{ workspace, key: projectKey, section: "issues" }} />
        )
        return [
            {
                id: projectKey,
                label: <span className="block @max-sm/panel:max-w-10 truncate">{projectName}</span>,
                render: projectLink,
                menu: { label: projectName, render: projectLink },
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
                    <span className="flex min-w-0 gap-1.5">
                        <span className="tabular shrink-0 whitespace-nowrap text-fg-secondary">{issueKey}</span>{" "}
                        <span className="sr-only">{title}</span>
                    </span>
                ),
            },
        ]
    }, [workspace, projectKey, projectName, issueKey, parentKey, title, status])

    return (
        <ShellHeader
            crumbs={crumbs}
            phoneTitle={issueKey}
            menu={<RowMenu getActions={getActions} label="Issue actions" className="size-8" />}
            wideActions={
                <>
                    <NeighborLink workspace={workspace} issueKey={previousKey} label="Previous issue">
                        <ArrowUp />
                        <CollapsibleLabel>Previous</CollapsibleLabel>
                    </NeighborLink>
                    <NeighborLink workspace={workspace} issueKey={nextKey} label="Next issue">
                        <ArrowDown />
                        <CollapsibleLabel>Next</CollapsibleLabel>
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
            className={buttonVariants({ variant: "ghost" })}
        >
            {children}
        </Link>
    )
}
