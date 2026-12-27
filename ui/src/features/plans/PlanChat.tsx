import { BlockState } from "@denrei/kit/components/app/block-state"
import { Button } from "@denrei/kit/components/ui/button"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { Plus, X } from "lucide-react"
import { type Ref, useImperativeHandle, useMemo, useRef, useState } from "react"
import { type PlanTab, usePageCommandContext } from "@/commands"
import {
    canReleaseQueue,
    NewSessionComposer,
    type NewSessionInput,
    SessionConversation,
    type SessionConversationHandle,
    SessionStop,
    useAgentChoices,
    useSession,
} from "@/features/sessions"
import { PlanReplyUndo } from "./PlanReplyUndo"
import type { PlanSelection } from "./plan-pane"
import { usePlanActions, usePlanReplies } from "./plans-data"
import { reportFailure, reportUndoneReply } from "./use-plan-commands"

const PROMPTS: Record<PlanTab, readonly string[]> = {
    board: ["Draw the flow", "Draw the main screen", "Show the error state", "What is missing?"],
    outline: ["Draft the epics and issues", "What is missing?", "Split this into smaller issues"],
    facts: ["Find the open questions", "What could go wrong?", "List the decisions"],
    scratchpad: ["Turn my notes into issues", "Sum up my notes"],
}

type PromptChipsProps = { tab: PlanTab; onPick: (prompt: string) => void }

function PromptChips({ tab, onPick }: PromptChipsProps) {
    return (
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {PROMPTS[tab].map((prompt) => (
                <Button key={prompt} variant="outline" size="sm" onClick={() => onPick(prompt)}>
                    {prompt}
                </Button>
            ))}
        </div>
    )
}

type SelectionChipsProps = Pick<PlanChatProps, "selection" | "onSelect">

function SelectionChips({ selection, onSelect }: SelectionChipsProps) {
    if (selection.length === 0) return null
    return (
        <ul aria-label="The message is about" className="flex flex-wrap gap-1.5 pb-2">
            {selection.map(({ item_id, label }) => (
                <li
                    key={item_id}
                    className="flex h-6 max-w-full items-center gap-1 rounded-md bg-band pr-1 pl-2 text-fg-secondary text-meta max-md:h-touch max-md:pr-0"
                >
                    <span className="truncate">{label}</span>
                    <button
                        type="button"
                        aria-label={`Leave out ${label}`}
                        onClick={() => onSelect(selection.filter((item) => item.item_id !== item_id))}
                        className="grid place-items-center rounded-sm text-fg-tertiary hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:size-touch"
                    >
                        <X className="size-3" />
                    </button>
                </li>
            ))}
        </ul>
    )
}

export type PlanChatProps = {
    workspace: string
    planId: string
    tab: PlanTab
    selection: readonly PlanSelection[]
    onSelect: (selection: readonly PlanSelection[]) => void
    ref?: Ref<SessionConversationHandle>
    sessionId: string | null
    projectId?: string
    onStart: (input: NewSessionInput) => Promise<void>
}

/** The agent session a plan is discussed in, or a composer that starts one. */
export function PlanChat({ workspace, sessionId, projectId, onStart, ...running }: PlanChatProps) {
    const [replacedId, setReplacedId] = useState<string>()

    return (
        <div data-keys-pass className="flex min-h-0 flex-1 flex-col">
            {sessionId && sessionId !== replacedId ? (
                <RunningChat
                    key={sessionId}
                    workspace={workspace}
                    sessionId={sessionId}
                    onNewChat={() => setReplacedId(sessionId)}
                    {...running}
                />
            ) : (
                <NewChat workspace={workspace} projectId={projectId} onStart={onStart} />
            )}
        </div>
    )
}

type NewChatProps = Pick<PlanChatProps, "workspace" | "projectId" | "onStart">

function NewChat({ workspace, projectId, onStart }: NewChatProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)

    return (
        <KeyboardInset>
            <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto px-4 pb-4 max-md:mb-(--keyboard-inset) max-md:pb-safe-keyboard">
                <p className="pb-1 text-fg-tertiary text-ui">
                    Describe the feature. The agent drafts the plan with you.
                </p>
                <NewSessionComposer
                    workspace={workspace}
                    agents={agents}
                    agentsState={agentsState}
                    onRetryAgents={retry}
                    projectId={projectId}
                    onStart={onStart}
                />
            </div>
        </KeyboardInset>
    )
}

type RunningChatProps = Pick<PlanChatProps, "workspace" | "planId" | "tab" | "selection" | "onSelect" | "ref"> & {
    sessionId: string
    onNewChat: () => void
}

function RunningChat({ workspace, planId, tab, selection, onSelect, sessionId, onNewChat, ref }: RunningChatProps) {
    const conversation = useRef<SessionConversationHandle>(null)
    useImperativeHandle(ref, () => conversation.current as SessionConversationHandle)
    const sessionState = useSession(workspace, sessionId)
    const { session, isLoading, notFound, error, retry, onStop, onRelease } = sessionState
    const { agents } = useAgentChoices(workspace, sessionId)
    const hasEnded = notFound || session?.status === "closed"
    const { undoReply } = usePlanActions(workspace)
    const replies = usePlanReplies(workspace, planId)
    const turnEnds = useMemo(() => {
        const undo = (entryId: string) => void undoReply(planId, entryId).then(reportUndoneReply, reportFailure)

        return new Map(
            replies?.map((entryId) => [entryId, <PlanReplyUndo key={entryId} onUndo={() => undo(entryId)} />]),
        )
    }, [replies, undoReply, planId])
    const lastChange = session?.entries.filter(({ entry_id }) => replies?.includes(entry_id)).at(-1)?.entry_id
    usePageCommandContext({
        planChat: hasEnded ? { startNew: onNewChat } : undefined,
        planReply: lastChange
            ? { undo: () => void undoReply(planId, lastChange).then(reportUndoneReply, reportFailure) }
            : undefined,
    })

    if (session)
        return (
            <SessionConversation
                ref={conversation}
                workspace={workspace}
                session={session}
                agents={agents}
                turnEnds={turnEnds}
                actions={{
                    ...sessionState,
                    onSend: (input) =>
                        sessionState.onSend({ ...input, plan_item_ids: selection.map(({ item_id }) => item_id) }),
                }}
                newSession={{ label: "New chat", render: <button type="button" onClick={onNewChat} /> }}
                beforeDock={
                    <>
                        <SelectionChips selection={selection} onSelect={onSelect} />
                        <div className="flex pb-2 empty:hidden">
                            {session.status === "idle" && (
                                <PromptChips tab={tab} onPick={(prompt) => conversation.current?.fill(prompt)} />
                            )}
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
