import { EmptyState } from "@denrei/kit/components/app/chrome"
import type { ComposerHandle } from "@denrei/kit/components/app/composer"
import { DockedPanel } from "@denrei/kit/components/app/docked-panel"
import { type RemovableChip, RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useRouteContext } from "@tanstack/react-router"
import { Maximize2, Sparkles, SquarePen } from "lucide-react"
import { type ReactNode, type RefObject, useEffect, useMemo, useRef } from "react"
import { CommandButton } from "@/commands"
import {
    ChatUnavailable,
    canReleaseQueue,
    NewSessionComposer,
    type SendInput,
    SessionConversation,
    type SessionConversationHandle,
    SessionStop,
    useAgentChoices,
    useSession,
    useStartSession,
} from "@/features/sessions"
import { MANAGER_ROLES } from "@/lib/roles"

type About = Pick<SendInput, "page_id" | "selected_text">

export type AssistantPanelProps = {
    workspace: string
    projectId?: string
    sessionId?: string
    chips: readonly RemovableChip[]
    onRemoveChip: (id: string) => void
    /** What goes with the next message: the chips that are left. */
    about: About
    /** Grows each time the person asks, to put the caret in the message box. */
    focusRequest: number
    onStarted: (sessionId: string) => void
    onSent: () => void
    onNewChat: () => void
    onClose: () => void
}

export function AssistantPanel({
    workspace,
    projectId,
    sessionId,
    chips,
    onRemoveChip,
    about,
    focusRequest,
    onStarted,
    onSent,
    onNewChat,
    onClose,
}: AssistantPanelProps) {
    const context =
        chips.length > 0 ? (
            <RemovableChips aria-label="The message is about" chips={chips} onRemove={onRemoveChip} />
        ) : undefined
    const chat = { workspace, context, about, focusRequest }

    return (
        <DockedPanel
            title="Assistant"
            icon={<Sparkles />}
            onClose={onClose}
            actions={
                sessionId && (
                    <>
                        <CommandButton commandId="assistant-chat-new" variant="ghost" size="icon-sm">
                            <SquarePen />
                        </CommandButton>
                        <CommandButton commandId="assistant-chat-open" variant="ghost" size="icon-sm">
                            <Maximize2 />
                        </CommandButton>
                    </>
                )
            }
        >
            {sessionId ? (
                <RunningChat key={sessionId} sessionId={sessionId} onSent={onSent} onNewChat={onNewChat} {...chat} />
            ) : (
                <NewChat projectId={projectId} onStarted={onStarted} {...chat} />
            )}
        </DockedPanel>
    )
}

// A phone would open its keyboard over the sheet.
function useFocusOnRequest(chat: RefObject<{ focus(): void } | null>, request: number, isReady: boolean) {
    const isMobile = useIsMobile()
    useEffect(() => {
        if (request > 0 && isReady && !isMobile) chat.current?.focus()
    }, [chat, request, isReady, isMobile])
}

type ChatProps = { workspace: string; context: ReactNode; about: About; focusRequest: number }

type NewChatProps = ChatProps & Pick<AssistantPanelProps, "projectId" | "onStarted">

function NewChat({ workspace, projectId, context, about, focusRequest, onStarted }: NewChatProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const startSession = useStartSession(workspace)
    const assistants = useMemo(() => agents.filter((agent) => agent.is_assistant), [agents])
    const composer = useRef<ComposerHandle>(null)
    useFocusOnRequest(composer, focusRequest, agentsState === "ready")

    if (agentsState === "ready" && assistants.length === 0) return <NotSetUp />

    return (
        <KeyboardInset>
            <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-4 pb-4 max-md:mb-(--keyboard-inset) max-md:pb-safe-keyboard">
                <NewSessionComposer
                    ref={composer}
                    workspace={workspace}
                    agents={assistants}
                    agentsState={agentsState}
                    onRetryAgents={retry}
                    projectId={projectId}
                    context={context}
                    onStart={async (input) => {
                        const { session_id } = await startSession({ ...input, ...about })
                        onStarted(session_id)
                    }}
                />
            </div>
        </KeyboardInset>
    )
}

function NotSetUp() {
    const role = useRouteContext({ from: "/$workspace", select: (context) => context.workspace.role })
    const canManage = MANAGER_ROLES.includes(role)

    return (
        <div className="flex flex-1">
            <EmptyState
                icon={<Sparkles />}
                title="The assistant is not set up"
                description={canManage ? "Add an Assistant agent in Settings → Agents." : "Ask an admin to set it up."}
                action={
                    canManage ? (
                        <CommandButton commandId="go-agent-settings" variant="outline">
                            Go to agent settings
                        </CommandButton>
                    ) : undefined
                }
            />
        </div>
    )
}

type RunningChatProps = ChatProps & Pick<AssistantPanelProps, "onSent" | "onNewChat"> & { sessionId: string }

function RunningChat({ workspace, sessionId, context, about, focusRequest, onSent, onNewChat }: RunningChatProps) {
    const sessionState = useSession(workspace, sessionId)
    const { session, onStop, onRelease } = sessionState
    const conversation = useRef<SessionConversationHandle>(null)
    useFocusOnRequest(conversation, focusRequest, session !== undefined)

    if (!session) return <ChatUnavailable {...sessionState} onNewChat={onNewChat} />

    return (
        <SessionConversation
            ref={conversation}
            workspace={workspace}
            session={session}
            context={context}
            actions={{
                ...sessionState,
                onSend: (input) => sessionState.onSend({ ...input, ...about }).then(onSent),
            }}
            newSession={{ label: "New chat", render: <button type="button" onClick={onNewChat} /> }}
            beforeDock={
                <div className="flex empty:hidden">
                    <SessionStop
                        session={session}
                        onStop={onStop}
                        canRelease={canReleaseQueue(session)}
                        onRelease={onRelease}
                    />
                </div>
            }
        />
    )
}
