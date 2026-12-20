import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { ListHeader, ListRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Button } from "@denrei/kit/components/ui/button"
import { Switch } from "@denrei/kit/components/ui/switch"
import { describeRecurrence, fromRRule } from "@denrei/kit/lib/recurrence"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Circle, Play } from "lucide-react"
import { type ComponentProps, memo } from "react"
import { RowTitleLink } from "@/features/issues"
import { agentPerson, SessionStatusIcon } from "@/features/sessions"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo } from "@/lib/dates"
import type { LoopSummary } from "./loops-data"
import { LOOPS_PAGE, type LoopCommands, loopMenuActions } from "./use-loop-commands"

const AVATAR_SIZE = 16
const MS_PER_MINUTE = 60_000
const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const HOURS_BEFORE_DAYS = 48

export const loopColumn = {
    schedule: "w-64",
    agent: "w-32",
    owner: "w-32",
    lastRun: "w-16",
    actions: "w-24",
}

export function nextRunLabel(iso: string): string {
    const minutes = Math.max(1, Math.round((Date.parse(iso) - Date.now()) / MS_PER_MINUTE))
    if (minutes < MINUTES_PER_HOUR) return `Next in ${minutes}m`
    const hours = Math.round(minutes / MINUTES_PER_HOUR)
    return hours < HOURS_BEFORE_DAYS ? `Next in ${hours}h` : `Next in ${Math.round(hours / HOURS_PER_DAY)}d`
}

export const LoopColumnsHeader = memo(function LoopColumnsHeader() {
    return (
        <ListHeader>
            <span className="w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">Name</span>
            <RowColumn priority={2}>
                <span className={cn("shrink-0", loopColumn.schedule)}>Schedule</span>
            </RowColumn>
            <RowColumn priority={3}>
                <span className={cn("shrink-0", loopColumn.agent)}>Agent</span>
            </RowColumn>
            <RowColumn priority={4}>
                <span className={cn("shrink-0", loopColumn.owner)}>Owner</span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className={cn("shrink-0 text-right", loopColumn.lastRun)}>Last run</span>
            </RowColumn>
            <span className={cn("shrink-0", loopColumn.actions)}>
                <span className="sr-only">Actions</span>
            </span>
        </ListHeader>
    )
})

export type LoopRowProps = Omit<ComponentProps<"div">, "children"> & {
    loop: LoopSummary
    workspace: string
    focused: boolean
    getCommands: (loop: LoopSummary) => LoopCommands
}

const LoopRowView = memo(function LoopRowView({ loop, workspace, focused, getCommands, ...props }: LoopRowProps) {
    const { title, enabled, agent, owner, last_run } = loop
    const tone = enabled ? "text-fg-secondary" : "text-fg-tertiary"
    const commands = getCommands(loop)

    return (
        <ListRow focused={focused} {...props}>
            {last_run ? (
                <SessionStatusIcon status={last_run.status} />
            ) : (
                <Circle role="img" aria-label="Never run" className="size-3.5 shrink-0 text-fg-quaternary" />
            )}
            <RowTitleLink
                link={<Link to="/$workspace/loops/$loop_id" params={{ workspace, loop_id: loop.loop_id }} />}
                className={cn("flex-1 truncate", !enabled && "text-fg-tertiary")}
            >
                <span title={title}>{title}</span>
            </RowTitleLink>
            <RowColumn priority={2}>
                <span className={cn("flex shrink-0 items-center gap-1.5 text-meta", loopColumn.schedule, tone)}>
                    <span className="truncate">{describeRecurrence(fromRRule(loop.recurrence))}</span>
                    {enabled && loop.next_run_at && (
                        <span className="shrink-0 text-fg-tertiary">{nextRunLabel(loop.next_run_at)}</span>
                    )}
                </span>
            </RowColumn>
            <RowColumn priority={3}>
                <span className={cn("flex shrink-0 items-center gap-1.5 text-meta", loopColumn.agent, tone)}>
                    {agent ? (
                        <>
                            <Person person={agentPerson(agent.user_id, agent.name)} size={AVATAR_SIZE} />
                            <span className="truncate">{agent.name}</span>
                        </>
                    ) : (
                        <span className="text-fg-tertiary">No agent</span>
                    )}
                </span>
            </RowColumn>
            <RowColumn priority={4}>
                <span className={cn("flex shrink-0 items-center gap-1.5 text-meta", loopColumn.owner, tone)}>
                    <Person person={{ name: owner.name, hue: hueFor(owner.user_id) }} size={AVATAR_SIZE} />
                    <span className="truncate">{owner.name}</span>
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className={cn("tabular shrink-0 text-right text-fg-tertiary text-meta", loopColumn.lastRun)}>
                    {last_run ? compactAgo(last_run.started_at) : "Never"}
                </span>
            </RowColumn>
            <span
                className={cn(
                    "relative z-[1] flex shrink-0 items-center justify-end gap-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-focused:opacity-100 has-data-popup-open:opacity-100",
                    loopColumn.actions,
                )}
            >
                {commands.canEdit && (
                    <>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Run ${title} now`}
                            title={commands.runBlocker ?? "Run now"}
                            disabled={commands.runBlocker !== undefined}
                            className="text-fg-tertiary hover:text-fg-primary"
                            onClick={commands.run}
                        >
                            <Play />
                        </Button>
                        <Switch
                            size="sm"
                            checked={enabled}
                            onCheckedChange={commands.setEnabled}
                            aria-label={`${title} on`}
                        />
                    </>
                )}
                <RowMenu
                    getActions={() => loopMenuActions(workspace, commands, LOOPS_PAGE)}
                    label={`Actions for ${title}`}
                />
            </span>
        </ListRow>
    )
})

export const LoopRow = withContextMenu(LoopRowView, ({ loop, workspace, getCommands }) =>
    loopMenuActions(workspace, getCommands(loop), LOOPS_PAGE),
)
