import { CollapsibleSection } from "@denrei/kit/components/app/collapsible-section"
import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { RowTitleLink } from "@denrei/kit/components/app/list"
import { HueDot } from "@denrei/kit/components/app/pills"
import { ProgressPercent } from "@denrei/kit/components/app/progress-ring"
import { TriangleAlert } from "lucide-react"
import type { ReactElement } from "react"
import { type IssueRefData, IssueRefs } from "./release-parts"

export type ReleaseEpicData = {
    epic_id: string
    title: string
    hue: Hue
    completed_issues: number
    counted_issues: number
    outside_open_issues: readonly IssueRefData[]
    link: ReactElement
}

export type ReleaseEpicsProps = { epics: readonly ReleaseEpicData[] }

export function ReleaseEpics({ epics }: ReleaseEpicsProps) {
    return (
        <CollapsibleSection title="Epics" storageKey="release-section:epics">
            {epics.length === 0 ? (
                <p className="text-fg-tertiary text-ui">No issue in this release belongs to an epic.</p>
            ) : (
                <ul className="-mx-2 flex flex-col">
                    {epics.map((epic) => (
                        <EpicItem key={epic.epic_id} epic={epic} />
                    ))}
                </ul>
            )}
        </CollapsibleSection>
    )
}

type EpicItemProps = { epic: ReleaseEpicData }

function EpicItem({ epic }: EpicItemProps) {
    const { title, completed_issues, counted_issues, outside_open_issues } = epic

    return (
        <li className="relative flex flex-col gap-1 rounded-md px-2 py-2 text-ui transition-colors duration-150 hover:bg-hover hover:duration-0 has-focus-visible:bg-hover">
            <div className="flex min-w-0 items-center gap-2.5 max-md:min-h-touch">
                <HueDot hue={epic.hue} />
                <RowTitleLink link={epic.link} title={title} className="flex-1 truncate">
                    {title}
                </RowTitleLink>
                <ProgressPercent
                    value={completed_issues}
                    max={counted_issues}
                    label={`Progress of ${title} in this release: ${completed_issues} of ${counted_issues} issues completed`}
                />
            </div>
            {outside_open_issues.length > 0 && (
                <div className="flex gap-2 pl-[18px] text-fg-secondary text-meta">
                    <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-hue-amber-solid" />
                    <div className="wrap-anywhere min-w-0">
                        Open outside this release:
                        <IssueRefs issues={outside_open_issues} />
                    </div>
                </div>
            )}
        </li>
    )
}
