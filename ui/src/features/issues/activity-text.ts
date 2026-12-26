import type { PersonOption } from "@denrei/kit/components/app/pickers"
import type { AppView } from "@/features/apps"
import { releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import { appNames } from "./AppPicker"
import type { EpicData } from "./epics-data"
import type { ActivityData } from "./issue-feed-data"
import { PRIORITY_LABELS, TYPE_LABELS } from "./issue-icons"
import type { IssueType, StatusData } from "./issues-data"
import type { WorkspaceLabel } from "./labels-data"
import { RELATION_GROUPS } from "./relations-data"

export type ActivityLookups = {
    people: readonly PersonOption[]
    statuses: readonly StatusData[]
    labels: readonly WorkspaceLabel[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
    epics: readonly EpicData[]
}

const FIELD_NAMES: Record<string, string> = {
    title: "the title",
    reporter_id: "the reporter",
    parent_id: "the parent issue",
    epic_id: "the epic",
}

export function describeActivity({ kind, data }: Pick<ActivityData, "kind" | "data">, lookups: ActivityLookups) {
    const { people, statuses, labels, releases, apps, epics } = lookups
    const relationName =
        RELATION_GROUPS.find((group) => group.kind === data.kind)?.title.toLowerCase() ?? "related issue"
    const linkedKey = typeof data.key === "string" ? data.key : undefined
    const labelName = labels.find((label) => label.label_id === data.label_id)?.name ?? "a label"

    switch (kind) {
        case "issue.created":
            return "created the issue"
        case "issue.deleted":
            return "deleted the issue"
        case "issue.restored":
            return "restored the issue"
        case "label.added":
            return `added ${labelName}`
        case "label.removed":
            return `removed ${labelName}`
        case "relation.added":
            return `added a ${relationName} link${linkedKey ? ` to ${linkedKey}` : ""}`
        case "relation.removed":
            return `removed a ${relationName} link${linkedKey ? ` from ${linkedKey}` : ""}`
        case "criterion.added":
            return `added the criterion “${String(data.text)}”`
        case "criterion.edited":
            return `edited the criterion “${String(data.to)}”`
        case "criterion.marked":
            return `marked “${String(data.text)}” ${String(data.to)}`
        case "criterion.removed":
            return `removed the criterion “${String(data.text)}”`
        case "attachment.added":
            return `attached ${String(data.name)}`
        case "attachment.changed":
            return `edited the attachment ${String(data.name)}`
        case "attachment.removed":
            return `removed the attachment ${String(data.name)}`
        case "issue.changed": {
            const field = String(data.field)
            if (field === "description") return "updated the description"
            if (field === "status_id")
                return `moved to ${statuses.find((status) => status.status_id === data.to)?.name ?? "another status"}`
            if (field === "priority") return `set priority to ${PRIORITY_LABELS[Number(data.to)] ?? "none"}`
            if (field === "type") return `changed the type to ${TYPE_LABELS[data.to as IssueType] ?? String(data.to)}`
            if (field === "assignee_id") {
                if (data.to == null) return "removed the assignee"
                const assignee = people.find((person) => person.id === data.to)
                return `assigned to ${assignee?.name ?? "a former member"}`
            }
            if (field === "delegate_id") {
                if (data.to == null) return "removed the delegate"
                const delegate = people.find((person) => person.id === data.to)
                return `delegated to ${delegate?.name ?? "a former member"}`
            }
            if (field === "release_id") {
                if (data.to == null) return "removed the release"
                const release = releases.find((candidate) => candidate.release_id === data.to)
                return `set the release to ${release ? releaseLabel(release) : "a deleted release"}`
            }
            if (field === "app_ids") {
                const app_ids = data.to as string[]
                if (app_ids.length === 0) return "removed the apps"
                return `set the apps to ${appNames(app_ids, apps)}`
            }
            if (field === "epic_id") {
                if (data.to == null) return "removed the epic"
                const epic = epics.find((candidate) => candidate.epic_id === data.to)
                if (epic) return `added to ${epic.title}`
            }
            return `changed ${FIELD_NAMES[field] ?? field}`
        }
        default:
            return kind
    }
}
