import { Link } from "@tanstack/react-router"
import { type ReactNode, useMemo } from "react"
import type { ProjectData } from "@/features/projects"
import { type TrashItem, TrashList } from "@/features/trash"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"
import { StatusIcon } from "./issue-icons"
import { useProjectIssues, useTrashedIssues } from "./issues-data"
import { useIssueRemoval } from "./use-issue-removal"
import { filterIssues, type IssueViewSearch } from "./view-search"

export type TrashedIssuesProps = {
    workspace: string
    project: ProjectData
    search: IssueViewSearch
    noMatch?: ReactNode
}

export function TrashedIssues({ workspace, project, search, noMatch }: TrashedIssuesProps) {
    const { data: issues, isLoading, error, refetch } = useTrashedIssues(workspace, project.project_id)
    const { statuses, deleteIssue, restoreIssue } = useProjectIssues(workspace, project.project_id)
    const { restore } = useIssueRemoval({ deleteIssue, restoreIssue })

    const items = useMemo(() => {
        const statusById = new Map(statuses.map((status) => [status.status_id, status]))
        return filterIssues(issues ?? [], statuses, search).map((issue): TrashItem => {
            const key = issueKey(project, issue)
            return {
                id: issue.issue_id,
                title: issue.title,
                code: key,
                icon: <StatusIcon status={statusById.get(issue.status_id)} />,
                deleted_at: issue.deleted_at ?? issue.updated_at,
                link: <Link to="/$workspace/issue/$key" params={{ workspace, key }} data-issue-id={issue.issue_id} />,
                context: {
                    issue: {
                        ...issueCommandContext({ issue, key, pickers: [], openPicker: () => undefined }),
                        restore: () => void restore(issue.issue_id),
                    },
                },
            }
        })
    }, [issues, statuses, search, project, workspace, restore])

    return (
        <TrashList
            label="Trashed issues"
            items={items}
            isLoading={isLoading}
            error={error?.message}
            onRetry={() => void refetch()}
            noMatch={issues && issues.length > 0 ? noMatch : undefined}
        />
    )
}
