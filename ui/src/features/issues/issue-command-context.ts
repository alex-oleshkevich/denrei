import { type CommandContext, type IssuePickerKind, openOverlay } from "@/commands"
import type { IssueData } from "./issues-data"

type IssueCommandContext = NonNullable<CommandContext["issue"]>

type IssueCommandContextInput = {
    issue: IssueData
    key: string
    pickers: readonly IssuePickerKind[]
    openPicker: IssueCommandContext["openPicker"]
    addCriterion?: () => void
    onDelete?: () => void
}

export const issueCommandContext = ({
    issue,
    key,
    pickers,
    openPicker,
    addCriterion,
    onDelete,
}: IssueCommandContextInput): IssueCommandContext => ({
    key,
    title: issue.title,
    isDeleted: Boolean(issue.deleted_at),
    remove: onDelete,
    addSubIssue: () =>
        openOverlay("createIssue", { parent: { issue_id: issue.issue_id, key, project_id: issue.project_id } }),
    addCriterion,
    openPicker,
    pickers,
})
