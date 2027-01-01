import { RowTitleLink } from "@denrei/kit/components/app/list"
import { LoadedPropGroup } from "@denrei/kit/components/app/properties"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { useRef } from "react"
import { isRunnerOffline, SessionStatusIcon, statusLabelOf } from "@/features/sessions"
import { ago } from "@/lib/dates"
import type { IssueSessionData } from "./issue-sessions-data"

export type IssueSessionsProps = {
    workspace: string
    sessions: readonly IssueSessionData[]
    delegateId: string | null
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
    onRunAgain: (session_id: string) => void
}

export function IssueSessions({ workspace, sessions, delegateId, onRunAgain, ...group }: IssueSessionsProps) {
    const isNamed = sessions.length > 1 || sessions[0]?.agent?.user_id !== delegateId
    return (
        <LoadedPropGroup title="Sessions" {...group}>
            {sessions.map((session) => (
                <IssueSessionRow
                    key={session.session_id}
                    workspace={workspace}
                    session={session}
                    isNamed={isNamed}
                    onRunAgain={onRunAgain}
                />
            ))}
        </LoadedPropGroup>
    )
}

function describe(session: IssueSessionData) {
    const { status, runner, question, is_waiting, can_run_again } = session
    const isOffline = isRunnerOffline(session)
    const state = statusLabelOf(status, isOffline)
    const failure = runner ? `Did not start on ${runner.name}` : "Did not start"
    if (status === "closed") return { state, detail: can_run_again ? failure : undefined }
    if (status === "error") return { state, detail: can_run_again ? failure : "Stopped before it finished" }
    if (is_waiting && !isOffline) return { state: "Not started" }
    const offline = runner ? `${runner.name} is offline` : "The agent has no runner"
    if (is_waiting) return { state, detail: runner ? `Starts when ${runner.name} connects` : offline }
    return { state, detail: question ?? (isOffline ? offline : undefined) }
}

type IssueSessionRowProps = Pick<IssueSessionsProps, "workspace" | "onRunAgain"> & {
    session: IssueSessionData
    isNamed: boolean
}

function IssueSessionRow({ workspace, session, isNamed, onRunAgain }: IssueSessionRowProps) {
    const { session_id, status, agent, since, can_run_again } = session
    const { state, detail } = describe(session)
    const row = useRef<HTMLDivElement>(null)
    const runAgain = () => {
        // The button goes away with the failure, and the keyboard focus must stay in the row.
        row.current?.querySelector("a")?.focus()
        onRunAgain(session_id)
    }
    return (
        <div
            ref={row}
            className="press-row relative flex min-w-0 gap-2.5 rounded-lg px-2 py-1.5 text-ui max-md:text-row transition-colors duration-150 hover:bg-band hover:duration-0 max-md:min-h-touch"
        >
            <span aria-hidden className="grid h-lh w-4 shrink-0 place-items-center">
                <SessionStatusIcon status={status} isRunnerOffline={isRunnerOffline(session)} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                    <RowTitleLink
                        link={<Link to="/$workspace/sessions/$session_id" params={{ workspace, session_id }} />}
                        className="flex gap-2 after:rounded-lg"
                    >
                        <span className="shrink-0">{state}</span>
                        <span className={isNamed ? "truncate font-normal text-fg-tertiary" : "sr-only"}>
                            {agent?.name}
                        </span>
                    </RowTitleLink>
                    <time dateTime={since} className="ml-auto shrink-0 text-fg-tertiary text-meta">
                        {ago(since)}
                    </time>
                </span>
                {detail && (
                    <span className="flex items-center gap-2 text-fg-tertiary text-meta max-md:items-baseline">
                        <span title={detail} className="wrap-anywhere line-clamp-2 min-w-0 flex-1">
                            {detail}
                        </span>
                        {can_run_again && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="relative z-[1] -mr-2.5 text-fg-primary max-md:items-start"
                                onClick={runAgain}
                            >
                                Run again
                            </Button>
                        )}
                    </span>
                )}
            </div>
        </div>
    )
}
