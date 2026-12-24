import { BlockState } from "@denrei/kit/components/app/block-state"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { useRef, useState } from "react"
import {
    canReleaseQueue,
    NewSessionComposer,
    type NewSessionInput,
    SessionConversation,
    type SessionDockHandle,
    SessionStop,
    useAgentChoices,
    useSession,
} from "@/features/sessions"

const PROMPTS = ["Draft the epics and issues", "What is missing?", "Split this into smaller issues"]

type PromptChipsProps = { onPick: (prompt: string) => void }

function PromptChips({ onPick }: PromptChipsProps) {
    return (
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {PROMPTS.map((prompt) => (
                <Button key={prompt} variant="outline" size="sm" onClick={() => onPick(prompt)}>
                    {prompt}
                </Button>
            ))}
        </div>
    )
}

export type PlanChatProps = {
    workspace: string
    sessionId: string | null
    projectId?: string
    onStart: (input: NewSessionInput) => Promise<void>
}

/** The agent session a plan is discussed in, or a composer that starts one. */
export function PlanChat({ workspace, sessionId, projectId, onStart }: PlanChatProps) {
    const [replacedId, setReplacedId] = useState<string>()

    return (
        <div data-keys-pass className="flex min-h-0 flex-1 flex-col">
            {sessionId && sessionId !== replacedId ? (
                <RunningChat
                    key={sessionId}
                    workspace={workspace}
                    sessionId={sessionId}
                    onNewChat={() => setReplacedId(sessionId)}
                />
            ) : (
                <NewChat workspace={workspace} projectId={projectId} onStart={onStart} />
            )}
        </div>
    )
}

type NewChatProps = Omit<PlanChatProps, "sessionId">

function NewChat({ workspace, projectId, onStart }: NewChatProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)

    return (
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto px-4 pb-4">
            <p className="pb-1 text-fg-tertiary text-ui">Describe the feature. The agent drafts the plan with you.</p>
            <NewSessionComposer
                workspace={workspace}
                agents={agents}
                agentsState={agentsState}
                onRetryAgents={retry}
                projectId={projectId}
                onStart={onStart}
            />
        </div>
    )
}

type RunningChatProps = { workspace: string; sessionId: string; onNewChat: () => void }

function RunningChat({ workspace, sessionId, onNewChat }: RunningChatProps) {
    const dock = useRef<SessionDockHandle>(null)
    const sessionState = useSession(workspace, sessionId)
    const { session, isLoading, notFound, error, retry, onStop, onRelease } = sessionState
    const { agents } = useAgentChoices(workspace, sessionId)

    if (session)
        return (
            <SessionConversation
                ref={dock}
                workspace={workspace}
                session={session}
                agents={agents}
                actions={sessionState}
                newSession={{ label: "New chat", render: <button type="button" onClick={onNewChat} /> }}
                beforeDock={
                    <div className="flex pb-2 empty:hidden">
                        {session.status === "idle" && <PromptChips onPick={(prompt) => dock.current?.fill(prompt)} />}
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

    if (notFound)
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
                <p className="text-fg-tertiary text-ui">This chat was deleted.</p>
                <Button variant="outline" onClick={onNewChat}>
                    <Plus /> New chat
                </Button>
            </div>
        )

    return (
        <BlockState
            isLoading={isLoading}
            loadingLabel="Loading chat"
            error={error}
            errorTitle="Could not load the chat"
            onRetry={retry}
        />
    )
}
