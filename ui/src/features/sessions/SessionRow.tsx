import { ListRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { type CSSProperties, memo } from "react"
import { RowTitleLink } from "@/features/issues"
import { agentPerson } from "./agent-person"
import { sessionPath } from "./session-paths"
import { SessionStatusIcon } from "./session-status"
import type { SessionSummary } from "./sessions-data"
import { contextLevel, percentOf, rowUsageText } from "./usage-format"

const AGENT_AVATAR_SIZE = 16

const RING_TONE = { normal: "normal", warning: "warning", full: "danger" } as const

export type SessionRowProps = {
    session: SessionSummary
    workspace: string
    style?: CSSProperties
    "data-index"?: number
}

export const SessionRow = memo(function SessionRow({
    session,
    workspace,
    style,
    "data-index": index,
}: SessionRowProps) {
    const { agent, context, model, effort } = session

    return (
        <ListRow style={style} data-index={index}>
            <SessionStatusIcon status={session.status} />
            <RowTitleLink link={<a href={sessionPath(workspace, session.session_id)} />} className="flex-1 truncate">
                <span title={session.title}>{session.title}</span>
            </RowTitleLink>
            <Person person={agentPerson(agent.name)} size={AGENT_AVATAR_SIZE} />
            <RowColumn priority={2}>
                <span className="w-[14ch] shrink-0 truncate text-fg-secondary">{agent.name}</span>
            </RowColumn>
            <RowColumn priority={3}>
                <span className="w-[16ch] shrink-0 truncate text-fg-tertiary text-meta">
                    {[model, effort].filter(Boolean).join(" · ")}
                </span>
            </RowColumn>
            <RowColumn priority={1}>
                <span className="tabular flex w-[7ch] shrink-0 items-center gap-1.5 text-fg-secondary text-meta">
                    {context && (
                        <span
                            role="img"
                            aria-label={`Context ${percentOf(context.used_tokens, context.window_tokens)}%`}
                            className="flex items-center gap-1.5"
                        >
                            <ProgressRing
                                value={context.used_tokens}
                                max={context.window_tokens}
                                label="Context window"
                                tone={RING_TONE[contextLevel(context)]}
                            />
                            {percentOf(context.used_tokens, context.window_tokens)}%
                        </span>
                    )}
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
        </ListRow>
    )
})
