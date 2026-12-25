import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { ListHeader, ListRow, type ListRowProps, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Switch } from "@denrei/kit/components/ui/switch"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { describeRecurrence, fromRRule } from "@denrei/kit/lib/recurrence"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { Circle } from "lucide-react"
import { type ComponentProps, memo } from "react"
import { agentPerson, SessionStatusIcon } from "@/features/sessions"
import { withContextMenu } from "@/hoc/withContextMenu"
import { compactAgo, compactUntil } from "@/lib/dates"
import type { LoopSummary } from "./loops-data"
import { LOOPS_PAGE, type LoopCommands, loopMenuActions } from "./use-loop-commands"

const AVATAR_SIZE = 16

const loopColumn = {
    schedule: "w-64",
    agent: "w-32",
    owner: "w-32",
    lastRun: "w-16",
    actions: "w-16",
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
    focused: ListRowProps["focused"]
    getCommands: (loop: LoopSummary) => LoopCommands
}

const LoopRowView = memo(function LoopRowView({ loop, workspace, focused, getCommands, ...props }: LoopRowProps) {
    const { title, enabled, agent, owner, last_run } = loop
    const tone = enabled ? "text-fg-secondary" : "text-fg-tertiary"
    const commands = getCommands(loop)
    const isMobile = useIsMobile()
    const statusIcon = last_run ? (
        <SessionStatusIcon status={last_run.status} isRunnerOffline={last_run.is_runner_offline} />
    ) : (
        <Circle role="img" aria-label="Never run" className="size-3.5 shrink-0 text-fg-quaternary" />
    )
    const link = <Link to="/$workspace/loops/$loop_id" params={{ workspace, loop_id: loop.loop_id }} />
    const schedule = describeRecurrence(fromRRule(loop.recurrence))
    const enabledSwitch = (
        <Switch
            size="sm"
            checked={enabled}
            disabled={!commands.canEdit}
            onCheckedChange={commands.setEnabled}
            // A switch takes Enter as well as Space, so the row's Open loop key must not see it.
            onKeyDown={(event) => event.key === "Enter" && event.stopPropagation()}
            aria-label={`${title} on`}
        />
    )
    const getActions = () => loopMenuActions(workspace, commands, LOOPS_PAGE)

    if (isMobile)
        return (
            <TwoLineRow
                focused={focused}
                {...props}
                icon={statusIcon}
                title={<span className={cn(!enabled && "text-fg-tertiary")}>{title}</span>}
                render={link}
                meta={[
                    schedule,
                    enabled && loop.next_run_at && `Next in ${compactUntil(loop.next_run_at)}`,
                    agent?.name ?? "No agent",
                ]
                    .filter(Boolean)
                    .join(" · ")}
                trailing={
                    <span className="flex items-center gap-3">
                        {enabledSwitch}
                        <RowMenu getActions={getActions} label={`Actions for ${title}`} />
                    </span>
                }
            />
        )

    return (
        <ListRow focused={focused} {...props}>
            {statusIcon}
            <RowTitleLink link={link} className={cn("flex-1 truncate", !enabled && "text-fg-tertiary")}>
                <span title={title}>{title}</span>
            </RowTitleLink>
            <RowColumn priority={2}>
                <span className={cn("flex shrink-0 items-center gap-1.5 text-meta", loopColumn.schedule, tone)}>
                    <span className="truncate">{schedule}</span>
                    {enabled && loop.next_run_at && (
                        <span className="shrink-0 text-fg-tertiary">Next in {compactUntil(loop.next_run_at)}</span>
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
            <span className={cn("relative z-[1] flex shrink-0 items-center justify-end gap-1.5", loopColumn.actions)}>
                {enabledSwitch}
                <RowMenu
                    className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-focused:opacity-100 aria-expanded:opacity-100"
                    getActions={getActions}
                    label={`Actions for ${title}`}
                />
            </span>
        </ListRow>
    )
})

export const LoopRow = withContextMenu(LoopRowView, ({ loop, workspace, getCommands }) =>
    loopMenuActions(workspace, getCommands(loop), LOOPS_PAGE),
)
