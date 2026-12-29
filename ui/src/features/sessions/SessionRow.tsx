import { ListRow, RowTitleLink, TwoLineRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { formatRunTime } from "@denrei/kit/lib/recurrence"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { type CSSProperties, memo, type Ref } from "react"
import { ago } from "@/lib/dates"
import { agentPerson } from "./agent-person"
import { ContextRing } from "./ContextRing"
import { SessionStatusIcon, statusLabelOf } from "./session-status"
import { agentNameOf, isRunnerOffline, type SessionSummary } from "./sessions-data"
import { rowUsageText } from "./usage-format"

const AGENT_AVATAR_SIZE = 16

export type SessionRowProps = {
    session: SessionSummary
    workspace: string
    startTimeZone?: string
    style?: CSSProperties
    "data-index"?: number
    ref?: Ref<HTMLDivElement>
}

export const SessionRow = memo(function SessionRow({ session, workspace, startTimeZone, ...props }: SessionRowProps) {
    const isMobile = useIsMobile()
    if (isMobile)
        return <SessionPhoneRow session={session} workspace={workspace} startTimeZone={startTimeZone} {...props} />

    const { context, model, effort } = session
    const agentName = agentNameOf(session)

    return (
        <ListRow {...props}>
            <SessionStatusIcon status={session.status} isRunnerOffline={isRunnerOffline(session.runner)} />
            <RowTitleLink
                link={
                    <Link
                        to="/$workspace/sessions/$session_id"
                        params={{ workspace, session_id: session.session_id }}
                    />
                }
                className="flex-1 truncate"
            >
                <span title={session.title}>{session.title}</span>
            </RowTitleLink>
            <Person person={agentPerson(session.agent?.user_id ?? "", agentName)} size={AGENT_AVATAR_SIZE} />
            <RowColumn priority={2}>
                <span className="w-[14ch] shrink-0 truncate text-fg-secondary">{agentName}</span>
            </RowColumn>
            <RowColumn priority={3}>
                <span className="w-[16ch] shrink-0 truncate text-fg-tertiary text-meta">
                    {[model, effort].filter(Boolean).join(" · ")}
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className="tabular flex w-[7ch] shrink-0 items-center gap-1.5 text-fg-secondary text-meta">
                    {context && <ContextRing context={context} />}
                </span>
            </RowColumn>
            <RowColumn priority={2}>
                <span
                    {...(session.cost_usd !== null && { role: "img", "aria-label": `Cost ${rowUsageText(session)}` })}
                    className="tabular w-[13ch] shrink-0 truncate text-right text-fg-secondary text-meta"
                >
                    {rowUsageText(session)}
                </span>
            </RowColumn>
            {startTimeZone && (
                <time
                    dateTime={session.started_at}
                    className="tabular w-[16ch] shrink-0 text-right text-fg-tertiary text-meta"
                >
                    {formatRunTime(new Date(session.started_at), startTimeZone)}
                </time>
            )}
        </ListRow>
    )
})

function SessionPhoneRow({ session, workspace, startTimeZone, ...props }: SessionRowProps) {
    const isOffline = isRunnerOffline(session.runner)
    const isAsking = session.status === "asking"
    const time = startTimeZone
        ? formatRunTime(new Date(session.started_at), startTimeZone)
        : ago(session.last_activity_at)
    const details = [session.issue?.key, agentNameOf(session), time].filter(Boolean)

    return (
        <TwoLineRow
            {...props}
            render={
                <Link to="/$workspace/sessions/$session_id" params={{ workspace, session_id: session.session_id }} />
            }
            icon={<SessionStatusIcon status={session.status} isRunnerOffline={isOffline} />}
            title={session.title}
            meta={
                <span className="flex items-center gap-1">
                    <span className={cn("shrink-0", isAsking && "font-medium text-status-started")}>
                        {statusLabelOf(session.status, isOffline)}
                    </span>
                    <span aria-hidden>·</span>
                    <span className="truncate">{details.join(" · ")}</span>
                </span>
            }
        />
    )
}
