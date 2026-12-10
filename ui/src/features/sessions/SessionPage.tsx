import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { SessionChat } from "./SessionChat"
import { SessionDock } from "./SessionDock"
import { SessionHeader } from "./SessionHeader"
import { useAgentChoices, useSession } from "./sessions-data"

const CLOCK_TICK_MS = 1000

export type SessionPageProps = { workspace: string; sessionId: string }

const attempt = (action: Promise<unknown>) =>
    action.catch(() => toast.add({ title: "That did not go through. Try again." }))

export function SessionPage({ workspace, sessionId }: SessionPageProps) {
    const { session, isLoading, notFound, error, retry, onSend, onAnswer, onStop, onForceStop, onRetry } = useSession(
        workspace,
        sessionId,
    )
    const agents = useAgentChoices(workspace)
    const composerRef = useRef<HTMLTextAreaElement>(null)
    const [now, setNow] = useState(Date.now)

    const isStopping = Boolean(session?.stop_requested_at)
    useEffect(() => {
        if (!isStopping) return
        const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
        return () => window.clearInterval(timer)
    }, [isStopping])

    const home = <Link to="/$workspace/inbox" params={{ workspace }} />

    if (session)
        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <SessionHeader
                    workspace={workspace}
                    session={session}
                    now={now}
                    onStop={() => void attempt(onStop())}
                    onForceStop={() => void attempt(onForceStop())}
                />
                <SessionChat
                    session={session}
                    onAnswer={(itemId, answer) => void attempt(onAnswer(itemId, answer))}
                    onOtherAnswer={() => composerRef.current?.focus()}
                    onRetry={(itemId) => void attempt(onRetry(itemId))}
                />
                <div className="@container shrink-0 px-4 pb-4 @md:px-8">
                    <div className="mx-auto w-full max-w-doc">
                        <SessionDock
                            key={session.session_id}
                            session={session}
                            agents={agents}
                            inputRef={composerRef}
                            onSend={(input) => void attempt(onSend(input))}
                        />
                    </div>
                </div>
            </div>
        )

    if (isLoading)
        return (
            <>
                <ShellHeader crumbs={[{ label: "Sessions" }, { label: <Skeleton className="h-4 w-40" /> }]} />
                <div role="status" aria-label="Loading session" className="flex flex-col gap-3 px-10 pt-8">
                    <Skeleton className="h-8 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-1/2" />
                </div>
            </>
        )

    if (notFound)
        return (
            <>
                <ShellHeader crumbs={[{ label: "Session not found" }]} />
                <NotFoundState line="Session not found" home={home} />
            </>
        )

    return (
        <>
            <ShellHeader crumbs={[{ label: "Sessions" }]} />
            <ErrorState message={error} onReload={retry} home={home} />
        </>
    )
}
