import { memo } from "react"
import type { EpicState } from "./epics-data"
import { StatusIcon, type StatusIconData } from "./issue-icons"

export const EPIC_STATES: readonly EpicState[] = ["in_progress", "planned", "done"]

export const EPIC_STATE_LABEL: Record<EpicState, string> = {
    planned: "Planned",
    in_progress: "In progress",
    done: "Done",
}

const stateGlyph: Record<EpicState, StatusIconData> = {
    planned: { name: EPIC_STATE_LABEL.planned, category: "unstarted" },
    in_progress: { name: EPIC_STATE_LABEL.in_progress, category: "started" },
    done: { name: EPIC_STATE_LABEL.done, category: "completed" },
}

export type EpicStateIconProps = { state: EpicState; className?: string }

export const EpicStateIcon = memo(function EpicStateIcon({ state, className }: EpicStateIconProps) {
    return <StatusIcon status={stateGlyph[state]} className={className} />
})
