import { ListRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { HueDot, Pill } from "@denrei/kit/components/app/pills"
import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import type { RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { cn } from "@denrei/kit/lib/utils"
import { type ComponentProps, memo, type ReactElement } from "react"
import { EPIC_STATE_LABEL, type EpicData, EpicStateIcon, RowTitleLink } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { formatDate } from "@/lib/dates"
import { epicColumn } from "./EpicColumnsHeader"

export type EpicRowProps = Omit<ComponentProps<"div">, "children"> & {
    epic: EpicData
    lead: PersonOption | undefined
    link: ReactElement
    getActions: (epic: EpicData) => readonly RowMenuAction[]
}

const EpicRowView = memo(function EpicRowView({ epic, lead, link, getActions, ...props }: EpicRowProps) {
    const { title, hue, state, target_date, counted_issues, completed_issues } = epic
    const percent = counted_issues > 0 ? Math.round((completed_issues / counted_issues) * 100) : 0
    return (
        <ListRow {...props}>
            <HueDot hue={hue} />
            <RowTitleLink link={link} className="flex-1 truncate">
                <span title={title}>{title}</span>
            </RowTitleLink>
            <span className={cn("flex shrink-0", epicColumn.status)}>
                <Pill icon={<EpicStateIcon state={state} className="size-3" />}>{EPIC_STATE_LABEL[state]}</Pill>
            </span>
            <RowColumn priority={4}>
                <span className={cn("flex shrink-0 items-center gap-1.5", epicColumn.lead)}>
                    {lead && (
                        <>
                            <Person person={lead} size={16} />
                            <span className="truncate text-fg-secondary text-meta">{lead.name}</span>
                        </>
                    )}
                </span>
            </RowColumn>
            <RowColumn priority={3}>
                <span className={cn("tabular flex shrink-0 text-fg-secondary text-meta", epicColumn.target)}>
                    {target_date ? formatDate(`${target_date}T00:00:00`) : "—"}
                </span>
            </RowColumn>
            <RowColumn priority={2}>
                <span className={cn("tabular flex shrink-0 text-fg-secondary text-meta", epicColumn.issues)}>
                    {counted_issues}
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className={cn("flex shrink-0 items-center gap-1.5", epicColumn.progress)}>
                    <ProgressRing
                        value={completed_issues}
                        max={counted_issues}
                        label={`Progress of ${title}: ${completed_issues} of ${counted_issues} issues completed`}
                    />
                    <span className="tabular text-fg-secondary text-meta">{percent}%</span>
                </span>
            </RowColumn>
        </ListRow>
    )
})

export const EpicRow = withContextMenu(EpicRowView, ({ epic, getActions }) => getActions(epic))
