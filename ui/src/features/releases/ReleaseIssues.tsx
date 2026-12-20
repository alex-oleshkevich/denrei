import { BlockState } from "@denrei/kit/components/app/block-state"
import { GroupBand, List } from "@denrei/kit/components/app/list"
import type { PersonData } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import type { ReactElement } from "react"
import { IssueRow, type IssueType, type StatusIconData } from "@/features/issues"

export type ReleaseIssueData = {
    issue_id: string
    issue_key: string
    title: string
    type: IssueType
    status: StatusIconData | undefined
    priority: number
    assignee?: PersonData
    updated: string
    app_ids: readonly string[]
    link: ReactElement
}

export type ReleaseIssuesProps = {
    apps: readonly { app_id: string; name: string }[]
    issues: readonly ReleaseIssueData[]
    isLoading?: boolean
    error?: string
    onRetry: () => void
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
                isEmpty
                emptyIcon={<CircleDot />}
                emptyTitle="No issues in this release"
                emptyDescription="Set an issue's release to plan it here."
            />
        )
    }

    const groups = apps
        .map((app) => ({ app, rows: issues.filter((issue) => issue.app_ids.includes(app.app_id)) }))
        .filter(({ rows }) => rows.length > 0)
    const withoutApp = issues.filter((issue) => issue.app_ids.length === 0)

    return (
        <List aria-label="Issues" className="min-h-0 flex-1 overflow-auto">
            {withoutApp.map((issue) => (
                <ReleaseIssueRow key={issue.issue_id} issue={issue} />
            ))}
            {groups.map(({ app, rows }) => (
                <section key={app.app_id} aria-label={app.name}>
                    <GroupBand label={app.name} />
                    {rows.map((issue) => (
                        <ReleaseIssueRow key={issue.issue_id} issue={issue} />
                    ))}
                </section>
            ))}
        </List>
    )
}

function ReleaseIssueRow({ issue }: { issue: ReleaseIssueData }) {
    return (
        <IssueRow
            issueKey={issue.issue_key}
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
