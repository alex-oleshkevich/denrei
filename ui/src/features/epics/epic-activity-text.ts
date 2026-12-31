import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { formatShortDay } from "@denrei/kit/lib/dates"
import type { EpicActivityData } from "./epic-feed-data"

export type EpicPageTitle = { page_id: string; title: string }

export type EpicActivityLookups = { people: readonly PersonOption[]; pages: readonly EpicPageTitle[] }

export function describeEpicActivity(
    { kind, data }: Pick<EpicActivityData, "kind" | "data">,
    { people, pages }: EpicActivityLookups,
) {
    const pageTitle = pages.find((page) => page.page_id === data.page_id)?.title

    switch (kind) {
        case "epic.created":
            return "created the epic"
        case "epic.deleted":
            return "deleted the epic"
        case "epic.restored":
            return "restored the epic"
        case "epic.page_added":
            return pageTitle ? `added the page ${pageTitle}` : "added a page"
        case "epic.page_removed":
            return pageTitle ? `removed the page ${pageTitle}` : "removed a page"
        case "epic.changed":
            switch (data.field) {
                case "title":
                    return `renamed the epic to “${String(data.to)}”`
                case "description":
                    return "updated the description"
                case "lead_id": {
                    if (data.to == null) return "removed the lead"
                    const lead = people.find((person) => person.id === data.to)
                    return `set the lead to ${lead?.name ?? "a former member"}`
                }
                case "start_date":
                case "target_date": {
                    const name = data.field === "start_date" ? "start date" : "target date"
                    return data.to == null
                        ? `removed the ${name}`
                        : `set the ${name} to ${formatShortDay(String(data.to))}`
                }
                case "hue":
                    return "changed the color"
                default:
                    return kind
            }
        default:
            return kind
    }
}
