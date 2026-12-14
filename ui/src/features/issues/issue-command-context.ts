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

const doNothing = () => undefined

export const issueCommandContext = ({
    issue,
    key,
    pickers,
    openPicker,
    addCriterion,
    onDelete = doNothing,
}: IssueCommandContextInput): IssueCommandContext => ({
    key,
    isDeleted: Boolean(issue.deleted_at),
    remove: onDelete,
    restore: doNothing,
    addCriterion,
    addSubIssue: () =>
        openOverlay("createIssue", { parent: { issue_id: issue.issue_id, key, project_id: issue.project_id } }),
    openPicker,
    pickers,
})
