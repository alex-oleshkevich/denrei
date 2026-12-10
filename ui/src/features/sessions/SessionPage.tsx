import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { ArrowLeft } from "lucide-react"
import { useState } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { SessionChat } from "./SessionChat"
import { SessionDock } from "./SessionDock"
import { SessionHeader } from "./SessionHeader"
import { sessionsPath } from "./session-paths"
import { SessionStatusLabel } from "./session-status"
import { useAgentChoices, useSession } from "./sessions-data"
import { UsagePanel } from "./UsagePanel"

export type SessionPageProps = { workspace: string; sessionId: string }

async function attempt(action: Promise<unknown>) {
    try {
        await action
    } catch {
        toast.add({ title: "That did not go through. Try again." })
    }
}

export function SessionPage({ workspace, sessionId }: SessionPageProps) {
    const { session, isLoading, notFound, error, retry, onSend, onAnswer, onStop, onSetOptions } = useSession(
        workspace,
        sessionId,
    )
    const { agents } = useAgentChoices(workspace)
    const [now] = useState(Date.now)

    // biome-ignore lint/a11y/useAnchorContent: the route state renders the label inside the link
    const home = <a href={sessionsPath(workspace)} />

    if (session) {
        const runnerChoice = agents
            .find((agent) => agent.user_id === session.agent.user_id)
            ?.runners.find((runner) => runner.runner_id === session.runner.runner_id)

        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <SessionHeader workspace={workspace} session={session} onStop={onStop} />
                <SplitView
                    asideLabel="Details"
                    storageKey="session-aside"
                    fillHeight
                    asideFirstWhenStacked
                    aside={
                        <>
                            <SessionStatusLabel
                                status={session.status}
                                offlineRunner={session.runner.is_online ? undefined : session.runner.name}
                            />
                            <UsagePanel session={session} now={now} />
                        </>
                    }
                    main={
                        <>
                            <SessionChat
                                session={session}
                                workspace={workspace}
                                onAnswer={(entryId, optionId) => void attempt(onAnswer(entryId, optionId))}
                            />
                            <div className="@container shrink-0 px-4 pb-4 @md:px-8">
                                <div className="mx-auto w-full max-w-doc">
                                    <SessionDock
                                        key={session.session_id}
                                        session={session}
                                        workspace={workspace}
                                        runnerChoice={runnerChoice}
                                        onSend={(input) => attempt(onSend(input))}
                                        onSetOptions={(options) => void attempt(onSetOptions(options))}
                                    />
                                </div>
                            </div>
                        </>
                    }
                />
            </div>
        )
    }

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
                <ShellHeader crumbs={[{ label: "Sessions" }]} />
                <NotFoundState
                    line="Session not found"
                    home={home}
                    homeLabel="Back to sessions"
                    homeIcon={<ArrowLeft />}
                />
            </>
        )

    return (
        <>
            <ShellHeader crumbs={[{ label: "Sessions" }]} />
            <ErrorState
                message={error}
                onReload={retry}
                home={home}
                homeLabel="Back to sessions"
                homeIcon={<ArrowLeft />}
            />
        </>
    )
}
