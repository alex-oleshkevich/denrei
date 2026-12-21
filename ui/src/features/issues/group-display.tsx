import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { HueDot, type LabelData } from "@denrei/kit/components/app/pills"
import type { ReactNode } from "react"
import type { AppView } from "@/features/apps"
import { RELEASE_STAGE, releaseLabel } from "@/features/releases/release-parts"
import type { ReleaseView } from "@/features/releases/releases-data"
import type { EpicData } from "./epics-data"
import { UNASSIGNED } from "./issue-groups"
import { PRIORITY_LABELS, PriorityIcon, StatusIcon } from "./issue-icons"
import type { StatusData } from "./issues-data"
import type { GroupBy } from "./view-search"

export type GroupDisplay = { icon: ReactNode; label: string }

export type GroupLookups = {
    statusById: ReadonlyMap<string, StatusData>
    peopleById: ReadonlyMap<string, PersonData>
    labelById: ReadonlyMap<string, LabelData>
    epicById: ReadonlyMap<string, EpicData>
    releaseById: ReadonlyMap<string, ReleaseView>
    appById: ReadonlyMap<string, AppView>
}

export function groupDisplayOf(groupBy: GroupBy, groupId: string, lookups: GroupLookups): GroupDisplay {
    if (groupBy === "priority") {
        return { icon: <PriorityIcon priority={Number(groupId)} />, label: PRIORITY_LABELS[Number(groupId)] ?? "" }
    }
    if (groupBy === "assignee") {
        const person = lookups.peopleById.get(groupId)
        return {
            icon: <Person person={person} />,
            label: person?.name ?? (groupId === UNASSIGNED ? "Unassigned" : "Former member"),
        }
    }
    if (groupBy === "label") {
        const label = lookups.labelById.get(groupId)
        return { icon: label && <HueDot hue={label.hue} />, label: label?.name ?? "No label" }
    }
    if (groupBy === "epic") {
        const epic = lookups.epicById.get(groupId)
        return { icon: epic && <HueDot hue={epic.hue} />, label: epic?.title ?? "No epic" }
    }
    if (groupBy === "release") {
        const release = lookups.releaseById.get(groupId)
        return {
            icon: release && <StatusIcon status={RELEASE_STAGE[release.stage]} />,
            label: release ? releaseLabel(release) : "No release",
        }
    }
    if (groupBy === "app") return { icon: null, label: lookups.appById.get(groupId)?.name ?? "No app" }
    if (groupBy === "none") return { icon: null, label: "All issues" }
    const status = lookups.statusById.get(groupId)
    return { icon: <StatusIcon status={status} />, label: status?.name ?? "Unknown status" }
}
