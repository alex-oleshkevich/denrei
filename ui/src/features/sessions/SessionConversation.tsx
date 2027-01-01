import type { ComposerDraft } from "@denrei/kit/components/app/composer"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { type ReactElement, type ReactNode, type Ref, useImperativeHandle, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { apiErrorMessage } from "@/lib/api"
import { CHAT_SCROLLBAR_VAR, SessionChat, type SessionChatHandle, type SessionChatProps } from "./SessionChat"
import { SessionDock, type SessionDockHandle } from "./SessionDock"
import type { PromptContext, PromptEntry, SessionDetail, useSession } from "./sessions-data"
import { reportFailure, WaitingMessagesConnected } from "./WaitingMessagesConnected"

function rethrowWithToast(error: unknown): never {
    toast.add({ title: apiErrorMessage(error, "text") })
    throw error
}

export type SessionConversationHandle = SessionDockHandle & SessionChatHandle

export type SessionConversationProps = {
    workspace: string
    session: SessionDetail
    actions: Pick<
        ReturnType<typeof useSession>,
        "onSend" | "onSteer" | "onChangeMessage" | "onRemoveMessage" | "onAnswer" | "onRelease"
    >
    newSession: { label: string; render: ReactElement }
    /** Sits between the waiting messages and the message box. */
    beforeDock?: ReactNode
    turnEnds?: SessionChatProps["turnEnds"]
    /** What the next message is about, in the message box. */
    context?: ReactNode
    about?: PromptContext
    onSent?: (sent?: string) => void
    draft?: ComposerDraft
    ref?: Ref<SessionConversationHandle>
}

/** The chat, the waiting messages and the message box of one session. */
export function SessionConversation({
    workspace,
    session,
    actions,
    newSession,
    beforeDock,
    turnEnds,
    context,
    about,
    onSent,
    draft,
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
        focusEntry: (entry_id) => chat.current?.focusEntry(entry_id),
    }))
    const isMobile = useIsMobile()
    const isClosed = session.status === "closed"
    const questions = session.entries.filter((entry) => entry.kind === "question")
    const openQuestion = isClosed ? undefined : questions.find((question) => !question.answer)
    usePageCommandContext({
        sessionQuestion: openQuestion && {
            answer: () =>
                openQuestion.options.length > 0
                    ? chat.current?.focusEntry(openQuestion.entry_id)
                    : dock.current?.focus(),
        },
    })
    const focusComposerAfterAnswer = () => {
        if (!editing) onSent?.()
        const active = document.activeElement
        const isFocusLost = active === document.body || active?.closest("[data-answer-card]")
        if (!isMobile && isFocusLost) dock.current?.focus()
    }
    if (editedSessionId !== session.session_id) {
        setEditedSessionId(session.session_id)
        setEditing(undefined)
    }

    return (
        <>
            <SessionChat
                ref={chat}
                key={session.session_id}
                session={session}
                workspace={workspace}
                turnEnds={turnEnds}
                onAnswer={
                    isClosed
                        ? undefined
                        : (entryId, text) =>
                              actions
                                  .onAnswer(entryId, text, editing && about ? { plan_id: null } : about)
                                  .then(focusComposerAfterAnswer, reportFailure)
                }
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
                            context={context}
                            draft={draft}
                            editing={editing}
                            onSend={(input) =>
                                actions.onSend({ ...input, ...about }).then(() => {
                                    onSent?.(input.text)
                                    chat.current?.scrollToEnd()
                                }, rethrowWithToast)
                            }
                            onUpdate={(entry_id, input) =>
                                actions.onChangeMessage(entry_id, input).catch(rethrowWithToast)
                            }
                            onEditEnd={() => setEditing(undefined)}
                        />
                    </div>
                </div>
            </KeyboardInset>
        </>
    )
}
