import { formatDay } from "@denrei/kit/lib/dates"
import type { ReleaseActivity, ScopeData } from "./releases-data"

const GROUP_WINDOW_MS = 10 * 60 * 1000

type StatusLabel = { name: string; category: string }

// Rows written before release statuses hold the old stage words.
const OLD_STAGE_NAMES: Record<string, string> = { planned: "Planned", in_progress: "In progress" }

export function describeReleaseActivity({ kind, data }: Pick<ReleaseActivity, "kind" | "data">) {
    switch (kind) {
        case "release.created":
            return "created the release"
        case "release.released":
            return `released it on ${formatDay(String(data.released_on))}`
        case "release.deleted":
            return "deleted the release"
        case "release.restored":
            return "restored the release"
        case "release.notes_updated":
            return data.field === "release_notes" ? "updated the release notes" : "updated the notes"
        case "release.changed":
            return describeChange(String(data.field), data.from, data.to)
        default:
            return kind
    }
}

function describeStatusChange(from: StatusLabel, to: StatusLabel) {
    if (to.category === "canceled") return "canceled the release"
    if (from.category === "released" || from.category === "canceled") return "reopened the release"
    const isLocking = to.category === "stabilizing" && from.category !== "stabilizing"
    return `moved the release from ${from.name} to ${to.name}${isLocking ? " and locked its scope" : ""}`
}

function describeChange(field: string, from: unknown, to: unknown) {
    switch (field) {
        case "status":
            return describeStatusChange(from as StatusLabel, to as StatusLabel)
        case "version":
            return `changed the version from ${String(from)} to ${String(to)}`
        case "name":
            return to ? `renamed the release to “${String(to)}”` : "removed the name"
        case "target_date":
            return to ? `set the target date to ${formatDay(String(to))}` : "removed the target date"
        case "stage":
            if (to === "canceled") return "canceled the release"
            if (from === "released" || from === "canceled") return "reopened the release"
            return `moved the release to ${OLD_STAGE_NAMES[String(to)] ?? String(to)}`
        default:
            return `changed the ${field}`
    }
}

export const isScopeChange = ({ kind }: Pick<ReleaseActivity, "kind">) =>
    kind === "release.issues_added" || kind === "release.issues_removed"

function joins(first: ReleaseActivity, next: ReleaseActivity) {
    const isSameEdit =
        first.kind === next.kind &&
        first.actor_id === next.actor_id &&
        first.on_behalf_of === next.on_behalf_of &&
        Date.parse(next.created_at) - Date.parse(first.created_at) <= GROUP_WINDOW_MS
    if (!isSameEdit) return false
    if (next.kind === "release.notes_updated") return first.data.field === next.data.field

    const [a, b] = [first.data as ScopeData, next.data as ScopeData]
    return (
        next.kind === "release.issues_added" &&
        b.count === 1 &&
        !a.late &&
        !b.late &&
        a.from === b.from &&
        a.cause === b.cause
    )
}

/** Joins single additions, or saves of the notes, by one person within ten minutes into one row. */
export function groupActivity(activity: readonly ReleaseActivity[]) {
    const rows: ReleaseActivity[] = []
    let first: ReleaseActivity | undefined

    for (const event of activity) {
        const group = rows.at(-1)
        if (first && group && joins(first, event)) {
            if (event.kind === "release.notes_updated") {
                rows[rows.length - 1] = event
                continue
            }
            const [a, b] = [group.data as ScopeData, event.data as ScopeData]
            rows[rows.length - 1] = {
                ...group,
                created_at: event.created_at,
                data: { ...a, issue_ids: [...a.issue_ids, ...b.issue_ids], count: a.count + b.count },
                issues: [...(group.issues ?? []), ...(event.issues ?? [])],
            }
            continue
        }
        rows.push(event)
        const isSingleAddition = isScopeChange(event) && (event.data as ScopeData).count === 1
        first = isSingleAddition || event.kind === "release.notes_updated" ? event : undefined
    }

    return rows
}
