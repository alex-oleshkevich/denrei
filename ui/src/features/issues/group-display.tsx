import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { HueDot, type LabelData } from "@denrei/kit/components/app/pills"
import type { ReactNode } from "react"
import type { EpicData } from "./epics-data"
import { UNASSIGNED } from "./issue-groups"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon } from "./issue-icons"
import type { StatusData } from "./issues-data"
import type { GroupBy } from "./view-search"

export type GroupDisplay = { icon: ReactNode; label: string }

export function groupDisplayOf(
    groupBy: GroupBy,
    statuses: ReadonlyMap<string, StatusData>,
    people: ReadonlyMap<string, PersonData>,
    groupId: string,
    labels: ReadonlyMap<string, LabelData>,
    epics: ReadonlyMap<string, EpicData>,
): GroupDisplay {
    if (groupBy === "priority") {
        return { icon: <PriorityIcon priority={Number(groupId)} />, label: PRIORITY_LABELS[Number(groupId)] ?? "" }
    }
    if (groupBy === "assignee") {
        const person = people.get(groupId)
        return {
            icon: <Person person={person} />,
            label: person?.name ?? (groupId === UNASSIGNED ? "Unassigned" : "Former member"),
        }
    }
    if (groupBy === "label") {
        const label = labels.get(groupId)
        return { icon: label && <HueDot hue={label.hue} />, label: label?.name ?? "No label" }
    }
    if (groupBy === "epic") {
        const epic = epics.get(groupId)
        return { icon: epic && <HueDot hue={epic.hue} />, label: epic?.title ?? "No epic" }
    }
    if (groupBy === "none") return { icon: null, label: "All issues" }
    const status = statuses.get(groupId)
    return { icon: <StatusIcon status={status} />, label: status?.name ?? "Unknown status" }
}
