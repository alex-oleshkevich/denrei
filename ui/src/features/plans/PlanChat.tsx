import { BlockState } from "@denrei/kit/components/app/block-state"
import type { ComposerHandle } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { KeyboardInset } from "@denrei/kit/components/ui/mobile-sheet"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Plus, X } from "lucide-react"
import { type Ref, useCallback, useImperativeHandle, useMemo, useRef, useState } from "react"
import { commandActions, type PlanTab, usePageCommandContext } from "@/commands"
import {
    canReleaseQueue,
    NewSessionComposer,
    type NewSessionInput,
    SessionConversation,
    type SessionConversationHandle,
    type SessionDetail,
    SessionStop,
    sentEntries,
    useAgentChoices,
    useSession,
} from "@/features/sessions"
import { GrillCard } from "./grill/GrillCard"
import { type RoundEnd, type RoundQuestion, usePlanRound } from "./grill/round-data"
import { OutsideChanges } from "./OutsideChanges"
import { PlanReplyActions } from "./PlanReplyActions"
import type { PlanSelection } from "./plan-pane"
import { type PlanReply, usePlanActions, usePlanReplies } from "./plans-data"
import { reportFailure, reportUndoneReply } from "./use-plan-commands"

const PROMPTS: Record<PlanTab, readonly string[]> = {
    board: ["Draw the flow", "Draw the main screen", "Show the error state"],
    outline: ["Draft the epics and issues", "Split this into smaller issues"],
    facts: ["Find the open questions", "What could go wrong?", "List the decisions"],
    scratchpad: ["Turn my notes into issues", "Sum up my notes"],
}

const PROMPT_COMMAND_IDS = ["plan-grill", "plan-find-missing"]
const NO_REPLIES: readonly PlanReply[] = []

/** The replies that this chat shows, and what agents changed outside it. The newest come first. */
function splitReplies(replies: readonly PlanReply[], { status, entries }: SessionDetail) {
    const promptIds = sentEntries(entries)
        .filter(({ kind }) => kind === "prompt")
        .map(({ entry_id }) => entry_id)
    // The server takes no reply back while the agent still works on it.
    const isWorking = status === "running" || status === "asking"
    const openId = isWorking ? promptIds.at(-1) : undefined
    const shown = new Set<string | null>(promptIds)

    return {
        inChat: replies.filter(({ prompt_entry_id }) => shown.has(prompt_entry_id) && prompt_entry_id !== openId),
        outside: replies.filter(({ prompt_entry_id }) => !shown.has(prompt_entry_id)),
    }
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
            {commandActions(PROMPT_COMMAND_IDS, { planChat: { ask: onPick } }).map(
                (action) =>
                    "onSelect" in action && (
                        <Button key={action.id} variant="outline" size="sm" onClick={action.onSelect}>
                            {action.label}
                        </Button>
                    ),
            )}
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
                        className="press-shrink grid place-items-center rounded-sm text-fg-tertiary hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus max-md:size-touch"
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
    /** Brings the chat on the screen, for a command that writes in its message box. */
    onOpen: () => void
    /** Shows in the plan what a reply changed, while the chat covers the plan. */
    onShow?: (reply: PlanReply) => void
}

/** The agent session a plan is discussed in, or a composer that starts one. */
export function PlanChat({ sessionId, projectId, onStart, onShow, ref, ...chat }: PlanChatProps) {
    const { workspace, planId } = chat
    const [replacedId, setReplacedId] = useState<string>()
    const replies = usePlanReplies(workspace, planId) ?? NO_REPLIES
    const { undoReply } = usePlanActions(workspace)
    const undoing = useRef(new Set<string>())
    const undo = useCallback(
        (change_id: string) => {
            if (undoing.current.has(change_id)) return
            undoing.current.add(change_id)
            undoReply(planId, change_id).then(reportUndoneReply, (failure) => {
                undoing.current.delete(change_id)
                reportFailure(failure)
            })
        },
        [undoReply, planId],
    )

    return (
        <div data-keys-pass className="flex min-h-0 flex-1 flex-col">
            {sessionId && sessionId !== replacedId ? (
                <RunningChat
                    key={sessionId}
                    ref={ref}
                    sessionId={sessionId}
                    replies={replies}
                    onUndo={undo}
                    onShow={onShow}
                    onNewChat={() => setReplacedId(sessionId)}
                    {...chat}
                />
            ) : (
                <NewChat projectId={projectId} replies={replies} onUndo={undo} onStart={onStart} {...chat} />
            )}
        </div>
    )
}

type ChatProps = Pick<PlanChatProps, "workspace" | "planId" | "tab" | "selection" | "onSelect" | "onOpen"> & {
    replies: readonly PlanReply[]
    onUndo: (change_id: string) => void
}

type NewChatProps = ChatProps & Pick<PlanChatProps, "projectId" | "onStart">

function NewChat({ workspace, projectId, tab, selection, onSelect, onOpen, replies, onUndo, onStart }: NewChatProps) {
    const { agents, agentsState, retry } = useAgentChoices(workspace)
    const composer = useRef<ComposerHandle>(null)
    const hasAgents = agents.length > 0
    usePageCommandContext({
        planChat: hasAgents
            ? {
                  ask: (prompt) => {
                      onOpen()
                      composer.current?.fill(prompt)
                  },
              }
            : undefined,
    })

    return (
        <>
            <OutsideChanges changes={replies} onUndo={onUndo} />
            <KeyboardInset>
                <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-y-auto px-4 pb-4 max-md:mb-(--keyboard-inset) max-md:pb-safe-keyboard">
                    <p className="pb-1 text-fg-tertiary text-ui">
                        Describe the feature. The agent drafts the plan with you.
                    </p>
                    <SelectionChips selection={selection} onSelect={onSelect} />
                    {hasAgents && (
                        <div className="flex pb-2">
                            <PromptChips tab={tab} onPick={(prompt) => composer.current?.fill(prompt)} />
                        </div>
                    )}
                    <NewSessionComposer
                        ref={composer}
                        workspace={workspace}
                        agents={agents}
                        agentsState={agentsState}
                        onRetryAgents={retry}
                        projectId={projectId}
                        onStart={(input) =>
                            onStart({ ...input, plan_item_ids: selection.map(({ item_id }) => item_id) })
                        }
                    />
                </div>
            </KeyboardInset>
        </>
    )
}

type RunningChatProps = ChatProps &
    Pick<PlanChatProps, "onShow" | "ref"> & {
        sessionId: string
        onNewChat: () => void
    }

function RunningChat({
    workspace,
    planId,
    tab,
    selection,
    onSelect,
    onOpen,
    replies,
    onUndo,
    onShow,
    sessionId,
    onNewChat,
    ref,
}: RunningChatProps) {
    const isMobile = useIsMobile()
    const conversation = useRef<SessionConversationHandle>(null)
    useImperativeHandle(ref, () => conversation.current as SessionConversationHandle)
    const sessionState = useSession(workspace, sessionId)
    const { session, isLoading, notFound, error, retry, onStop, onRelease } = sessionState
    const hasEnded = notFound || session?.status === "closed"
    const { questions, answer, end } = usePlanRound(workspace, planId)
    const hasRound = !hasEnded && questions.length > 0
    const { inChat, outside } = useMemo(
        () => (session ? splitReplies(replies, session) : { inChat: NO_REPLIES, outside: NO_REPLIES }),
        [replies, session],
    )
    const actionsOf = useCallback(
        (reply: PlanReply) => ({
            undo: () => onUndo(reply.change_id),
            show: onShow && (() => onShow(reply)),
        }),
        [onUndo, onShow],
    )
    const turnEnds = useMemo(
        () =>
            new Map(
                inChat.map((reply) => {
                    const { undo, show } = actionsOf(reply)
                    return [
                        reply.prompt_entry_id ?? "",
                        <PlanReplyActions key={reply.change_id} onUndo={undo} onShow={show} />,
                    ]
                }),
            ),
        [inChat, actionsOf],
    )
    const newest = inChat[0]
    usePageCommandContext({
        planChat: hasEnded
            ? { startNew: onNewChat }
            : session && {
                  ask: (prompt) => {
                      onOpen()
                      conversation.current?.fill(prompt)
                  },
              },
        planReply: newest && actionsOf(newest),
    })

    const endRound = async (how: RoundEnd, shown: readonly RoundQuestion[]) => {
        await end(how, shown)
        // The card had the focus. On a phone this would open the keyboard.
        if (!isMobile) conversation.current?.focus()
    }

    if (session)
        return (
            <>
                <OutsideChanges changes={outside} onUndo={onUndo} />
                <SessionConversation
                    ref={conversation}
                    workspace={workspace}
                    session={session}
                    turnEnds={turnEnds}
                    actions={{
                        ...sessionState,
                        onSend: (input) =>
                            sessionState.onSend({ ...input, plan_item_ids: selection.map(({ item_id }) => item_id) }),
                    }}
                    newSession={{ label: "New chat", render: <button type="button" onClick={onNewChat} /> }}
                    beforeDock={
                        <>
                            {hasRound && <GrillCard questions={questions} onAnswer={answer} onEnd={endRound} />}
                            <SelectionChips selection={selection} onSelect={onSelect} />
                            <div className="flex pb-2 empty:hidden">
                                {session.status === "idle" && !hasRound && (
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
            </>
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
