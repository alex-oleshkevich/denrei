import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { type CommandContext, type IssuePickerKind, usePageCommandContext } from "@/commands"
import type { AppView } from "@/features/apps"
import type { ReleaseView } from "@/features/releases/releases-data"
import type { EpicData } from "./epics-data"
import { IssueProperties } from "./IssueProperties"
import type { IssueChange, IssueData, StatusData } from "./issues-data"
import type { WorkspaceLabel } from "./labels-data"

export const FOCUSED_ISSUE_PICKERS: readonly IssuePickerKind[] = [
    "status",
    "priority",
    "type",
    "assignee",
    "delegate",
    "reporter",
    "labels",
    "parent",
    "epic",
    "release",
    "apps",
]

export function FocusedIssueCommands({ context }: { context: NonNullable<CommandContext["issue"]> }) {
    usePageCommandContext({ issue: context })
    return null
}

export type KeyboardPickerProps = {
    workspace: string
    projectKey: string
    issue: IssueData
    kind: IssuePickerKind
    issues: readonly IssueData[]
    epics: readonly EpicData[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    statuses: readonly StatusData[]
    people: readonly PersonOption[]
    assignable: readonly PersonOption[]
    agents: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    onChange: (issueId: string, change: IssueChange) => unknown
    onClose: (kind: IssuePickerKind) => void
}

export function KeyboardPicker({ kind, onChange, onClose, ...props }: KeyboardPickerProps) {
    return (
        <div hidden>
            <IssueProperties
                {...props}
                onChange={(change) => onChange(props.issue.issue_id, change)}
                open={kind}
                onOpenChange={(picker) => (next) => {
                    if (!next) onClose(picker)
                }}
            />
        </div>
    )
}
