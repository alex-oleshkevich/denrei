import { BlockState } from "@denrei/kit/components/app/block-state"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import type { PersonData } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import { useMemo } from "react"
import { IssueRow, type IssueType, type StatusIconData } from "@/features/issues"
import { type GroupedItem, GroupedRows } from "./grouped-rows"
import type { IssueRefData } from "./release-parts"

export type ReleaseIssueData = IssueRefData & {
    type: IssueType
    status: StatusIconData | undefined
    priority: number
    assignee?: PersonData
    updated: string
    app_ids: readonly string[]
}

type ReleaseApp = { app_id: string; name: string }

export type ReleaseIssuesProps = {
    apps: readonly ReleaseApp[]
    issues: readonly ReleaseIssueData[]
    isLoading?: boolean
    error?: string
    onRetry?: () => void
}

export function ReleaseIssues({ apps, issues, isLoading, error, onRetry }: ReleaseIssuesProps) {
    const items = useMemo(() => listItems(apps, issues), [apps, issues])
    return (
        <BlockState
            error={error}
            errorTitle="Could not load issues"
            onRetry={onRetry}
            isLoading={isLoading}
            loadingLabel="Loading issues"
            empty={
                issues.length === 0 && (
                    <EmptyState
                        icon={<CircleDot />}
                        title="No issues in this release"
                        description="Set an issue's release to plan it here."
                    />
                )
            }
        >
            <GroupedRows
                label="Issues"
                items={items}
                renderRow={(issue, props) => (
                    <IssueRow
                        {...props}
                        issueKey={issue.issue_key}
                        title={issue.title}
                        type={issue.type}
                        status={issue.status}
                        priority={issue.priority}
                        assignee={issue.assignee}
                        updated={issue.updated}
                        link={issue.link}
                    />
                )}
            />
        </BlockState>
    )
}

type IssueItem = GroupedItem<ReleaseIssueData>

function listItems(apps: readonly ReleaseApp[], issues: readonly ReleaseIssueData[]): IssueItem[] {
    const byApp = new Map(apps.map((app) => [app.app_id, [] as ReleaseIssueData[]]))
    const withoutApp: IssueItem[] = []
    for (const issue of issues) {
        let hasApp = false
        for (const app_id of issue.app_ids) {
            const rows = byApp.get(app_id)
            if (!rows) continue
            rows.push(issue)
            hasApp = true
        }
        if (!hasApp) withoutApp.push({ type: "row", key: issue.issue_id, row: issue })
    }

    return [
        ...withoutApp,
        ...apps.flatMap(({ app_id, name }): IssueItem[] => {
            const rows = byApp.get(app_id) ?? []
            if (rows.length === 0) return []
            return [
                { type: "band", key: `band:${app_id}`, label: name },
                ...rows.map((issue): IssueItem => ({ type: "row", key: `${app_id}:${issue.issue_id}`, row: issue })),
            ]
        }),
    ]
}
