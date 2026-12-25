import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState, NotFoundState } from "@denrei/kit/components/app/route-states"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { ArrowLeft } from "lucide-react"
import { useRef, useState } from "react"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"
import { apiErrorMessage } from "@/lib/api"
import { SessionAside, SessionAsideSummary } from "./SessionAside"
import { CHAT_SCROLLBAR_VAR, SessionChat, type SessionChatHandle } from "./SessionChat"
import { SessionDock, type SessionDockHandle } from "./SessionDock"
import { SessionHeader, sessionsCrumb } from "./SessionHeader"
import { isQueueHeld, type PromptEntry, useAgentChoices, useSession, waitingMessages } from "./sessions-data"
import { WaitingMessagesConnected } from "./WaitingMessagesConnected"

export type SessionPageProps = { workspace: string; sessionId: string }

function notifyFailure() {
    toast.add({ title: "That did not go through. Try again." })
}

function rethrowWithToast(error: unknown): never {
    toast.add({ title: apiErrorMessage(error, "text") })
    throw error
}

export function SessionPage({ workspace, sessionId }: SessionPageProps) {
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
    const chat = useRef<SessionChatHandle>(null)
    const dock = useRef<SessionDockHandle>(null)
    if (editedSessionId !== sessionId) {
        setEditedSessionId(sessionId)
        setEditing(undefined)
    }
    const [now] = useState(Date.now)

    const home = <Link to="/$workspace/sessions" params={{ workspace }} />

    if (session) {
        const agentRunner = agents.find((agent) => agent.user_id === session.agent?.user_id)?.runner
        const runnerChoice =
            session.runner && agentRunner?.runner_id === session.runner.runner_id ? agentRunner : undefined

        return (
            <div className="flex min-h-0 flex-1 flex-col">
                <SessionHeader
                    workspace={workspace}
                    session={session}
                    onStop={onStop}
                    canRelease={
                        session.status !== "closed" &&
                        isQueueHeld(session.entries) &&
                        waitingMessages(session.entries).length > 0
                    }
                    onRelease={onRelease}
                />
                <SplitView
                    asideLabel="Details"
                    storageKey="session-aside"
                    fillHeight
                    asideFirstWhenStacked
                    asideSummary={<SessionAsideSummary session={session} />}
                    aside={<SessionAside session={session} workspace={workspace} now={now} />}
                    main={
                        <>
                            <SessionChat
                                ref={chat}
                                key={session.session_id}
                                session={session}
                                workspace={workspace}
                                onAnswer={(entryId, optionId) => onAnswer(entryId, optionId).catch(notifyFailure)}
                            />
                            <KeyboardInset>
                                <div
                                    className="@container shrink-0 px-4 pt-2 pb-6 max-md:mb-(--keyboard-inset) max-md:pb-safe-keyboard @md:px-8"
                                    style={{ marginRight: `var(${CHAT_SCROLLBAR_VAR}, 0px)` }}
                                >
                                    <div className="mx-auto flex w-full max-w-doc flex-col gap-4">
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
                                            runnerChoice={runnerChoice}
                                            editing={editing}
                                            onSend={(input) =>
                                                onSend(input).then(() => chat.current?.scrollToEnd(), rethrowWithToast)
                                            }
                                            onUpdate={(entry_id, input) =>
                                                onChangeMessage(entry_id, input).catch(rethrowWithToast)
                                            }
                                            onEditEnd={() => setEditing(undefined)}
                                            onSetOptions={(options) => void onSetOptions(options).catch(notifyFailure)}
                                        />
                                    </div>
                                </div>
                            </KeyboardInset>
                        </>
                    }
                />
            </div>
        )
    }

    if (isLoading) return <DetailLoading label="Loading session" parents={[sessionsCrumb(workspace)]} />

    if (notFound)
        return (
            <>
                <ShellHeader crumbs={[sessionsCrumb(workspace)]} />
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
            <ShellHeader crumbs={[sessionsCrumb(workspace)]} />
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
