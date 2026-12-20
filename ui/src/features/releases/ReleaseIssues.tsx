import { BlockState } from "@denrei/kit/components/app/block-state"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import { CircleDot } from "lucide-react"
import { IssueRow } from "@/features/issues"
import type { ReleaseAppRef, ReleaseIssueItem } from "./releases-data"

export type ReleaseIssuesProps = {
    apps: readonly ReleaseAppRef[]
    issues: readonly ReleaseIssueItem[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

const LIST_CLASS = "min-h-0 flex-1 overflow-auto"

function renderRow(key: string, issue: ReleaseIssueItem) {
    return (
        <IssueRow
            key={key}
            issueKey={issue.key}
            title={issue.title}
            type={issue.type}
            status={issue.status}
            priority={issue.priority}
            assignee={issue.assignee}
            updated={issue.updated}
            link={issue.link}
        />
    )
}

export function ReleaseIssues({ apps, issues, isLoading, error, onRetry }: ReleaseIssuesProps) {
    if (error || isLoading || issues.length === 0) {
        return (
            <BlockState
                error={error}
                errorTitle="Could not load issues"
                onRetry={onRetry}
                isLoading={isLoading}
                loadingLabel="Loading issues"
                isEmpty={issues.length === 0}
                emptyIcon={<CircleDot />}
                emptyTitle="No issues in this release"
            />
        )
    }

    if (apps.length === 0) {
        return (
            <List aria-label="Issues" className={LIST_CLASS}>
                {issues.map((issue) => renderRow(issue.issue_id, issue))}
            </List>
        )
    }

    const knownAppIds = new Set(apps.map((app) => app.app_id))
    const unassigned = issues.filter((issue) => !issue.app_ids.some((id) => knownAppIds.has(id)))

    return (
        <List aria-label="Issues" className={LIST_CLASS}>
            {unassigned.map((issue) => renderRow(`none:${issue.issue_id}`, issue))}
            {apps.map((app) => {
                const groupIssues = issues.filter((issue) => issue.app_ids.includes(app.app_id))
                if (groupIssues.length === 0) return null
                return (
                    <section key={app.app_id} aria-label={app.name}>
                        <GroupBand label={app.name} />
                        {groupIssues.map((issue) => renderRow(`${app.app_id}:${issue.issue_id}`, issue))}
                    </section>
                )
            })}
        </List>
    )
}
