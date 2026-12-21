import { Link } from "@tanstack/react-router"
import type { ReadinessReason } from "./release-parts"
import type { IssueRef, OutsideIssue, Reason } from "./releases-data"

export const toIssueRef = (workspace: string, issue: IssueRef | OutsideIssue) => ({
    ...issue,
    link: <Link to="/$workspace/issue/$key" params={{ workspace, key: issue.issue_key }} />,
})

export function toReadinessReason(workspace: string, reason: Reason): ReadinessReason {
    switch (reason.kind) {
        case "no_issues":
            return reason
        case "open_issue":
            return { ...reason, issue: toIssueRef(workspace, reason.issue) }
        case "open_sub_issue":
            return {
                ...reason,
                issue: toIssueRef(workspace, reason.issue),
                sub_issue: toIssueRef(workspace, reason.sub_issue),
            }
        case "open_epic":
            return { ...reason, issues: reason.issues.map((issue) => toIssueRef(workspace, issue)) }
    }
}
