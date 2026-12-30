import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { HueDot } from "@denrei/kit/components/app/pills"
import { ProgressPercent } from "@denrei/kit/components/app/progress-ring"
import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import type { ReactElement } from "react"

export type ReleaseEpicData = {
    epic_id: string
    title: string
    hue: Hue
    completed_issues: number
    counted_issues: number
    link: ReactElement
}

export type ReleaseEpicsProps = { epics: readonly ReleaseEpicData[] }

export function ReleaseEpics({ epics }: ReleaseEpicsProps) {
    if (epics.length === 0) return null
    return (
        <PropGroup title="Epics">
            {epics.map(({ epic_id, title, hue, link, completed_issues, counted_issues }) => (
                <PropRow key={epic_id} render={link} icon={<HueDot hue={hue} />} title={title}>
                    <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate">{title}</span>
                        <ProgressPercent
                            value={completed_issues}
                            max={counted_issues}
                            label={`Progress of ${title} in this release`}
                        />
                    </span>
                </PropRow>
            ))}
        </PropGroup>
    )
}
