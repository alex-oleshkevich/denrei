import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { type ReactElement, useRef, useState } from "react"
import { ShellHeader } from "@/layouts/PanelLayout"
import { apiErrorMessage } from "@/lib/api"
import { useDocumentTitle } from "@/lib/document-title"
import { SessionAside, SessionAsideSummary } from "./SessionAside"
import { CHAT_SCROLLBAR_VAR, SessionChat } from "./SessionChat"
import { SessionDock, type SessionDockHandle } from "./SessionDock"
import { SessionHeader, sessionsCrumb } from "./SessionHeader"
import { isQueueHeld, type PromptEntry, useAgentChoices, useSession, waitingMessages } from "./sessions-data"
import { WaitingMessagesConnected } from "./WaitingMessagesConnected"

type PageLink = { label: string; render: ReactElement }

export type SessionArea = { crumb: PageLink; backLabel: string; newSession: PageLink; hasAside: boolean }

export type SessionPageProps = { workspace: string; sessionId: string; area?: SessionArea }

const sessionsArea = (workspace: string): SessionArea => ({
    crumb: sessionsCrumb(workspace),
    backLabel: "Back to sessions",
    newSession: { label: "New session", render: <Link to="/$workspace/sessions/new" params={{ workspace }} /> },
    hasAside: true,
})

function notifyFailure() {
    toast.add({ title: "That did not go through. Try again." })
}

function rethrowWithToast(error: unknown): never {
    toast.add({ title: apiErrorMessage(error, "text") })
    throw error
}

export function SessionPage({ workspace, sessionId, area = sessionsArea(workspace) }: SessionPageProps) {
    const {
        session,
        isLoading,
        notFound,
        error,
        retry,
        onSend,
        onSteer,
        onChangeMessage,
        onRemoveMessage,
        onAnswer,
        onStop,
        onRelease,
        onSetOptions,
    } = useSession(workspace, sessionId)
    const { agents } = useAgentChoices(workspace, sessionId)
    const [editing, setEditing] = useState<PromptEntry>()
    const [editedSessionId, setEditedSessionId] = useState(sessionId)
    const dock = useRef<SessionDockHandle>(null)
    if (editedSessionId !== sessionId) {
        setEditedSessionId(sessionId)
        setEditing(undefined)
    }
    const [now] = useState(Date.now)

    useDocumentTitle([session?.title, area.crumb.label])

    if (session) {
        const agentRunner = agents.find((agent) => agent.user_id === session.agent?.user_id)?.runner
        const runnerChoice =
            session.runner && agentRunner?.runner_id === session.runner.runner_id ? agentRunner : undefined

        const chat = (
            <>
                <SessionChat
                    session={session}
                    workspace={workspace}
                    onAnswer={(entryId, optionId) => void onAnswer(entryId, optionId).catch(notifyFailure)}
                />
                <div
                    className="@container shrink-0 px-4 pb-4 @md:px-8"
                    style={{ marginRight: `var(${CHAT_SCROLLBAR_VAR}, 0px)` }}
                >
                    <div className="mx-auto w-full max-w-doc">
                        <WaitingMessagesConnected
                            session={session}
                            workspace={workspace}
                            editingId={editing?.entry_id}
                            onEdit={setEditing}
                            onSteer={onSteer}
                            onMove={(entry_id, position) => onChangeMessage(entry_id, { position })}
                            onRemove={onRemoveMessage}
                            onRelease={onRelease}
                            onFocusComposer={() => dock.current?.focus()}
                        />
                        <SessionDock
                            ref={dock}
                            key={session.session_id}
                            session={session}
                            workspace={workspace}
                            newSession={area.newSession}
                            runnerChoice={runnerChoice}
                            editing={editing}
                            onSend={(input) => onSend(input).catch(rethrowWithToast)}
                            onUpdate={(entry_id, input) => onChangeMessage(entry_id, input).catch(rethrowWithToast)}
                            onEditEnd={() => setEditing(undefined)}
                            onSetOptions={(options) => void onSetOptions(options).catch(notifyFailure)}
                        />
                    </div>
                </div>
            </>
        )

        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <SessionHeader
                    session={session}
                    onStop={onStop}
                    canRelease={
                        session.status !== "closed" &&
                        isQueueHeld(session.entries) &&
                        waitingMessages(session.entries).length > 0
                    }
                    onRelease={onRelease}
                    crumb={area.crumb}
                />
                {!area.hasAside ? (
                    chat
                ) : (
                    <SplitView
                        asideLabel="Details"
                        storageKey="session-aside"
                        fillHeight
                        asideFirstWhenStacked
                        asideSummary={<SessionAsideSummary session={session} />}
                        aside={<SessionAside session={session} workspace={workspace} now={now} />}
                        main={chat}
                    />
                )}
            </div>
        )
    }

    if (isLoading)
        return (
            <>
                <ShellHeader crumbs={[area.crumb, { label: <Skeleton className="h-4 w-40" /> }]} />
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
                <ShellHeader crumbs={[area.crumb]} />
                <NotFoundState
                    line="Session not found"
                    home={area.crumb.render}
                    homeLabel={area.backLabel}
                    homeIcon={<ArrowLeft />}
                />
            </>
        )

    return (
        <>
            <ShellHeader crumbs={[area.crumb]} />
            <ErrorState
                message={error}
                onReload={retry}
                home={area.crumb.render}
                homeLabel={area.backLabel}
                homeIcon={<ArrowLeft />}
            />
        </>
    )
}
