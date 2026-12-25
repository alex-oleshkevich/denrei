import { formatDay } from "@denrei/kit/lib/dates"
import type { ReleaseActivity } from "./releases-data"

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
    return `moved the release to ${to.name}`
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
