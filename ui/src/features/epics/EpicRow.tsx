import { ListRow, RowTitleLink } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { HueDot, Pill } from "@denrei/kit/components/app/pills"
import { ProgressPercent } from "@denrei/kit/components/app/progress-ring"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { cn } from "@denrei/kit/lib/utils"
import { CalendarDays } from "lucide-react"
import { type ComponentProps, memo, type ReactElement } from "react"
import { EPIC_STATE_LABEL, type EpicData, EpicStateIcon } from "@/features/issues"
import { withContextMenu } from "@/hoc/withContextMenu"
import { epicColumn } from "./EpicColumnsHeader"

export type EpicRowProps = Omit<ComponentProps<"div">, "children"> & {
    epic: EpicData
    lead: PersonOption | undefined
    link: ReactElement
    getActions: (epic: EpicData) => readonly RowMenuAction[]
}

const EpicRowView = memo(function EpicRowView({ epic, lead, link, getActions, className, ...props }: EpicRowProps) {
    const { title, hue, state, target_date, counted_issues, completed_issues } = epic
    const progressLabel = `Progress of ${title}: ${completed_issues} of ${counted_issues} issues completed`
    return (
        <ListRow
            {...props}
            className={cn(
                "shrink-0 @max-md/panel:h-auto @max-md/panel:min-h-14 @max-md/panel:py-2 max-md:h-auto max-md:min-h-14 max-md:py-2",
                className,
            )}
        >
            <HueDot hue={hue} />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <RowTitleLink
                    link={link}
                    title={title}
                    className="truncate text-fg-primary text-row @max-md/panel:line-clamp-2 @max-md/panel:whitespace-normal max-md:line-clamp-2 max-md:whitespace-normal"
                >
                    {title}
                </RowTitleLink>
                <span className="hidden flex-wrap items-center gap-x-3 gap-y-1 text-fg-tertiary text-meta @max-md/panel:flex max-md:flex">
                    <span className="flex shrink-0 items-center gap-1">
                        <EpicStateIcon state={state} className="size-3" />
                        {EPIC_STATE_LABEL[state]}
                    </span>
                    {target_date && (
                        <span className="flex shrink-0 items-center gap-1">
                            <CalendarDays aria-hidden className="size-3" />
                            {formatShortDay(target_date)}
                        </span>
                    )}
                    {lead && (
                        <span className="flex min-w-0 items-center gap-1">
                            <Person person={lead} size={16} />
                            <span className="truncate">{lead.name}</span>
                        </span>
                    )}
                    <ProgressPercent value={completed_issues} max={counted_issues} label={progressLabel} />
                </span>
            </span>
            <span className={cn("flex shrink-0 @max-md/panel:hidden max-md:hidden", epicColumn.status)}>
                <Pill icon={<EpicStateIcon state={state} className="size-3" />}>{EPIC_STATE_LABEL[state]}</Pill>
            </span>
            <RowColumn priority={4} className="max-md:hidden">
                <span className={cn("flex shrink-0 items-center gap-1.5", epicColumn.lead)}>
                    {lead && (
                        <>
                            <Person person={lead} size={16} />
                            <span className="truncate text-fg-secondary text-meta">{lead.name}</span>
                        </>
                    )}
                </span>
            </RowColumn>
            <RowColumn priority={3} className="max-md:hidden">
                <span className={cn("tabular flex shrink-0 text-fg-secondary text-meta", epicColumn.target)}>
                    {target_date ? formatShortDay(target_date) : "—"}
                </span>
            </RowColumn>
            <RowColumn priority={2} className="max-md:hidden">
                <span className={cn("tabular flex shrink-0 text-fg-secondary text-meta", epicColumn.issues)}>
                    {counted_issues}
                </span>
            </RowColumn>
            <RowColumn priority={1} className="max-md:hidden">
                <ProgressPercent
                    value={completed_issues}
                    max={counted_issues}
                    label={progressLabel}
                    className={epicColumn.progress}
                />
            </RowColumn>
            <span className={cn("relative z-[1] flex", epicColumn.actions)}>
                <RowMenu label={`Actions for ${title}`} getActions={() => getActions(epic)} />
            </span>
        </ListRow>
    )
})

export const EpicRow = withContextMenu(EpicRowView, ({ epic, getActions }) => getActions(epic))
