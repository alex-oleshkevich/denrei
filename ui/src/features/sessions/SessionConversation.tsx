import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { toast } from "@denrei/kit/components/ui/toast"
import { type ReactElement, type ReactNode, type Ref, useImperativeHandle, useRef, useState } from "react"
import { apiErrorMessage } from "@/lib/api"
import { CHAT_SCROLLBAR_VAR, SessionChat, type SessionChatHandle, type SessionChatProps } from "./SessionChat"
import { SessionDock, type SessionDockHandle } from "./SessionDock"
import type { AgentChoice, PromptEntry, SessionDetail, useSession } from "./sessions-data"
import { WaitingMessagesConnected } from "./WaitingMessagesConnected"

function notifyFailure() {
    toast.add({ title: "That did not go through. Try again." })
}

function rethrowWithToast(error: unknown): never {
    toast.add({ title: apiErrorMessage(error, "text") })
    throw error
}

export type SessionConversationHandle = SessionDockHandle & SessionChatHandle

export type SessionConversationProps = {
    workspace: string
    session: SessionDetail
    agents: readonly AgentChoice[]
    actions: Pick<
        ReturnType<typeof useSession>,
        "onSend" | "onSteer" | "onChangeMessage" | "onRemoveMessage" | "onAnswer" | "onRelease" | "onSetOptions"
    >
    newSession: { label: string; render: ReactElement }
    /** Sits between the waiting messages and the message box. */
    beforeDock?: ReactNode
    turnEnds?: SessionChatProps["turnEnds"]
    ref?: Ref<SessionConversationHandle>
}

/** The chat, the waiting messages and the message box of one session. */
export function SessionConversation({
    workspace,
    session,
    agents,
    actions,
    newSession,
    beforeDock,
    turnEnds,
    ref,
}: SessionConversationProps) {
    const [editing, setEditing] = useState<PromptEntry>()
    const [editedSessionId, setEditedSessionId] = useState(session.session_id)
    const chat = useRef<SessionChatHandle>(null)
    const dock = useRef<SessionDockHandle>(null)
    useImperativeHandle(ref, () => ({
        focus: () => dock.current?.focus(),
        fill: (text) => dock.current?.fill(text),
        scrollToEnd: () => chat.current?.scrollToEnd(),
        showEntry: (entry_id) => chat.current?.showEntry(entry_id),
    }))
    if (editedSessionId !== session.session_id) {
        setEditedSessionId(session.session_id)
        setEditing(undefined)
    }

    const agentRunner = agents.find((agent) => agent.user_id === session.agent?.user_id)?.runner
    const runnerChoice = session.runner && agentRunner?.runner_id === session.runner.runner_id ? agentRunner : undefined

    return (
        <>
            <SessionChat
                ref={chat}
                key={session.session_id}
                session={session}
                workspace={workspace}
                turnEnds={turnEnds}
                onAnswer={(entryId, optionId) => actions.onAnswer(entryId, optionId).catch(notifyFailure)}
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
                            onSteer={actions.onSteer}
                            onMove={(entry_id, position) => actions.onChangeMessage(entry_id, { position })}
                            onRemove={actions.onRemoveMessage}
                            onRelease={actions.onRelease}
                            onFocusComposer={() => dock.current?.focus()}
                        />
                        {beforeDock}
                        <SessionDock
                            ref={dock}
                            key={session.session_id}
                            session={session}
                            workspace={workspace}
                            newSession={newSession}
                            runnerChoice={runnerChoice}
                            editing={editing}
                            onSend={(input) =>
                                actions.onSend(input).then(() => chat.current?.scrollToEnd(), rethrowWithToast)
                            }
                            onUpdate={(entry_id, input) =>
                                actions.onChangeMessage(entry_id, input).catch(rethrowWithToast)
                            }
                            onEditEnd={() => setEditing(undefined)}
                            onSetOptions={(options) => void actions.onSetOptions(options).catch(notifyFailure)}
                        />
                    </div>
                </div>
            </KeyboardInset>
        </>
    )
}
