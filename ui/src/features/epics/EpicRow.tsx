import { ListRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { HueDot } from "@denrei/kit/components/app/pills"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { memo, type ReactElement } from "react"
import { EPIC_STATE_LABEL, type EpicData, EpicStateIcon, RowTitleLink } from "@/features/issues"
import { formatDate } from "@/lib/dates"

export type EpicRowProps = { epic: EpicData; lead: PersonOption | undefined; link: ReactElement }

export const EpicRow = memo(function EpicRow({ epic, lead, link }: EpicRowProps) {
    const { title, hue, state, target_date, counted_issues, completed_issues } = epic
    return (
        <ListRow>
            <HueDot hue={hue} />
            <RowTitleLink link={link} className="flex-1 truncate">
                <span title={title}>{title}</span>
            </RowTitleLink>
            <span className="flex shrink-0 items-center gap-1.5">
                <EpicStateIcon state={state} />
                <RowColumn priority={1}>
                    <span className="w-20 text-fg-secondary text-meta">{EPIC_STATE_LABEL[state]}</span>
                </RowColumn>
            </span>
            <RowColumn priority={3}>
                <span className="flex w-36 shrink-0 items-center gap-1.5">
                    {lead && (
                        <>
                            <Person person={lead} size={16} />
                            <span className="truncate text-fg-secondary text-meta">{lead.name}</span>
                        </>
                    )}
                </span>
            </RowColumn>
            <RowColumn priority={2}>
                <span className="tabular w-14 shrink-0 text-fg-secondary text-meta">
                    {target_date ? formatDate(`${target_date}T00:00:00`) : "—"}
                </span>
            </RowColumn>
            <ProgressBar
                value={completed_issues}
                max={counted_issues}
                label={`Progress of ${title}`}
                valueText={
                    counted_issues > 0
                        ? `${completed_issues} of ${counted_issues} issues completed`
                        : "No issues count toward progress"
                }
                className="w-16 shrink-0 @md/panel:w-24"
            />
        </ListRow>
    )
})
