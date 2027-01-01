import { EmptyState } from "@denrei/kit/components/app/chrome"
import type { ComposerDraft, ComposerHandle } from "@denrei/kit/components/app/composer"
import { DockedPanel } from "@denrei/kit/components/app/docked-panel"
import { type RemovableChip, RemovableChips } from "@denrei/kit/components/app/removable-chips"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Maximize2, Sparkles, SquarePen } from "lucide-react"
import { type ReactNode, type RefObject, useEffect, useMemo, useRef } from "react"
import { CommandButton, useIsCommandAvailable, useRunCommand } from "@/commands"
import { usePlanDiscussion } from "@/features/plans/PlanChat"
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
import { useAttachedPlan } from "@/features/sessions/sessions-data"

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
    canManageAgents: boolean
    /** Keeps the message being typed while the panel is closed. */
    draft: ComposerDraft
    onStarted: (sessionId: string, sent: string) => void
    onSent: (sent: string) => void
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
    canManageAgents,
    draft,
    onStarted,
    onSent,
    onNewChat,
    onClose,
}: AssistantPanelProps) {
    const run = useRunCommand()
    const openFull = useIsCommandAvailable("assistant-chat-open") ? () => run("assistant-chat-open") : undefined
    const context =
        chips.length > 0 ? (
            <RemovableChips aria-label="The message is about" chips={chips} onRemove={onRemoveChip} />
        ) : undefined
    const chat = { workspace, context, about, focusRequest, draft }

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
                        {openFull && (
                            <CommandButton commandId="assistant-chat-open" variant="ghost" size="icon-sm">
                                <Maximize2 />
                            </CommandButton>
                        )}
                    </>
                )
            }
        >
            {sessionId ? (
                <RunningChat
                    key={sessionId}
                    sessionId={sessionId}
                    onSent={onSent}
                    onNewChat={onNewChat}
                    openFull={openFull}
                    {...chat}
                />
            ) : (
                <NewChat projectId={projectId} canManageAgents={canManageAgents} onStarted={onStarted} {...chat} />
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

type ChatProps = { context: ReactNode } & Pick<AssistantPanelProps, "workspace" | "about" | "focusRequest" | "draft">

type NewChatProps = ChatProps & Pick<AssistantPanelProps, "projectId" | "canManageAgents" | "onStarted">

function NewChat({
    workspace,
    projectId,
    context,
    about,
    focusRequest,
    draft,
    canManageAgents,
    onStarted,
}: NewChatProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const startSession = useStartSession(workspace)
    const assistants = useMemo(() => agents.filter((agent) => agent.is_assistant), [agents])
    const composer = useRef<ComposerHandle>(null)
    useFocusOnRequest(composer, focusRequest, agentsState === "ready")

    if (agentsState === "ready" && assistants.length === 0) return <NotSetUp canManage={canManageAgents} />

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
                    draft={draft}
                    // The draft outlives this box, so the chat reads the typed text from it, not from `carryTo`.
                    onStart={async (input) => {
                        const { session_id } = await startSession({ ...input, ...about })
                        onStarted(session_id, input.text)
                    }}
                />
            </div>
        </KeyboardInset>
    )
}

function NotSetUp({ canManage }: { canManage: boolean }) {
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

type RunningChatProps = ChatProps &
    Pick<AssistantPanelProps, "onSent" | "onNewChat"> & {
        sessionId: string
        openFull?: () => void
    }

function RunningChat({
    workspace,
    sessionId,
    context,
    about,
    focusRequest,
    draft,
    onSent,
    onNewChat,
    openFull,
}: RunningChatProps) {
    const sessionState = useSession(workspace, sessionId)
    const { session, onStop, onRelease } = sessionState
    const conversation = useRef<SessionConversationHandle>(null)
    useFocusOnRequest(conversation, focusRequest, session !== undefined)
    const planId = useAttachedPlan(session, sessionState.isSending ? undefined : openFull, "dock")
    const { turnEnds, outsideChanges, round } = usePlanDiscussion(workspace, planId, session, conversation)

    if (!session) return <ChatUnavailable {...sessionState} onNewChat={onNewChat} />

    return (
        <>
            {outsideChanges}
            <SessionConversation
                ref={conversation}
                turnEnds={turnEnds}
                workspace={workspace}
                session={session}
                context={context}
                draft={draft}
                actions={{
                    ...sessionState,
                    onSend: (input) => sessionState.onSend({ ...input, ...about }).then(() => onSent(input.text)),
                }}
                newSession={{ label: "New chat", render: <button type="button" onClick={onNewChat} /> }}
                beforeDock={
                    <>
                        {round}
                        <div className="flex empty:hidden">
                            <SessionStop
                                session={session}
                                onStop={onStop}
                                canRelease={canReleaseQueue(session)}
                                onRelease={onRelease}
                            />
                        </div>
                    </>
                }
            />
        </>
    )
}
