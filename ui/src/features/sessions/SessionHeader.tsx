import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { GitBranch } from "lucide-react"
import { memo } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ago } from "@/lib/dates"
import { SessionStatusLabel } from "./session-status"
import { type SessionDetail, type SessionStatus, STOP_CONFIRM_WAIT_MS } from "./sessions-data"
import { UsageMeter } from "./UsageMeter"

const STOPPABLE: readonly SessionStatus[] = ["working", "needs_approval", "needs_answer", "runner_offline"]

export type SessionHeaderProps = {
    workspace: string
    session: SessionDetail
    onStop: () => void
    onForceStop: () => void
    now: number
}

type StopControlProps = Pick<SessionHeaderProps, "session" | "onStop" | "onForceStop" | "now">

function StopControl({ session, onStop, onForceStop, now }: StopControlProps) {
    if (session.stop_requested_at) {
        if (now - Date.parse(session.stop_requested_at) < STOP_CONFIRM_WAIT_MS)
            return <span className="px-2 text-fg-tertiary text-ui">Stopping…</span>
        return (
            <ConfirmDialog
                title="Force stop the session?"
                description={`${session.agent.name} did not confirm the stop. Force stop ends the session now and can lose work in progress.`}
                confirmLabel="Force stop"
                onConfirm={onForceStop}
            >
                <Button variant="outline" size="sm">
                    Force stop
                </Button>
            </ConfirmDialog>
        )
    }
    if (!STOPPABLE.includes(session.status)) return null
    return (
        <Button variant="outline" size="sm" onClick={onStop}>
            Stop
        </Button>
    )
}

export const SessionHeader = memo(function SessionHeader({
    workspace,
    session,
    onStop,
    onForceStop,
    now,
}: SessionHeaderProps) {
    const { issue, project, branch } = session
    const agent = { name: session.agent.name, hue: "indigo", agent: true } as const
    const starter = { name: session.started_by.name, hue: "indigo" } as const

    return (
        <>
            <ShellHeader
                crumbs={[{ label: "Sessions" }, { label: session.title }]}
                actions={
                    <>
                        <UsageMeter
                            usage={session.usage}
                            agentName={session.agent.name}
                            runnerOnline={session.runner_online}
                            now={now}
                        />
                        <StopControl session={session} onStop={onStop} onForceStop={onForceStop} now={now} />
                    </>
                }
            />
            <div className="@container shrink-0 px-4 pt-6 pb-3 @md:px-8">
                <div className="mx-auto flex w-full max-w-doc flex-col gap-2">
                    <h2 className="break-words font-medium text-fg-primary text-title">{session.title}</h2>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg-tertiary text-ui">
                        <SessionStatusLabel status={session.status} />
                        <Person person={agent} size={16} />
                        <span className="text-fg-secondary">{session.agent.name}</span>
                        {session.model && <span>· {session.model}</span>}
                        {session.effort && <span>· {session.effort}</span>}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg-tertiary text-ui">
                        {issue && (
                            <Link
                                to="/$workspace/issue/$key"
                                params={{ workspace, key: issue.key }}
                                className="flex min-w-0 items-center gap-1.5 rounded-md text-fg-secondary hover:text-fg-primary"
                            >
                                <span className="tabular shrink-0">{issue.key}</span>
                                <span className="truncate">{issue.title}</span>
                            </Link>
                        )}
                        {!issue && project && (
                            <Link
                                to="/$workspace/projects/$key/$section"
                                params={{ workspace, key: project.key, section: "issues" }}
                                className="flex min-w-0 items-center gap-1.5 rounded-md text-fg-secondary hover:text-fg-primary"
                            >
                                <InitialMark name={project.name} hue={project.hue} />
                                <span className="truncate">{project.name}</span>
                            </Link>
                        )}
                        {branch && (
                            <span className="flex min-w-0 items-center gap-1">
                                <GitBranch aria-hidden className="size-3.5 shrink-0" />
                                <span className="truncate font-mono">{branch}</span>
                                <CopyButton text={branch} what="branch" />
                            </span>
                        )}
                        <span className="flex items-center gap-1.5">
                            <Person person={starter} size={16} />
                            Started by {session.started_by.name} {ago(session.started_at)}
                        </span>
                    </p>
                </div>
            </div>
        </>
    )
})
