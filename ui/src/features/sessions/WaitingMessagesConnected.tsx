import { toast } from "@denrei/kit/components/ui/toast"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { type CommandContext, commandActions, usePageCommandContext } from "@/commands"
import { apiErrorMessage } from "@/lib/api"
import {
    agentNameOf,
    isQueueHeld,
    isRunnerOnline,
    type PromptEntry,
    type SessionDetail,
    waitingMessages,
} from "./sessions-data"
import { WaitingMessages } from "./WaitingMessages"

const WAITING_MESSAGE_COMMAND_IDS = [
    "waiting-message-steer",
    "waiting-message-edit",
    "waiting-message-move-up",
    "waiting-message-move-down",
    "waiting-message-remove",
]

type WaitingMessageContext = NonNullable<CommandContext["waitingMessage"]>

export const reportFailure = (failure: unknown) => toast.add({ title: apiErrorMessage(failure, "text"), type: "error" })

type PendingFocus = { focusId: string | undefined; isDone: (waiting: readonly PromptEntry[]) => boolean }

type WaitingMessageCommandsProps = { waitingMessage: WaitingMessageContext }

function WaitingMessageCommands({ waitingMessage }: WaitingMessageCommandsProps) {
    usePageCommandContext({ waitingMessage })
    return null
}

export type WaitingMessagesConnectedProps = {
    session: SessionDetail
    workspace: string
    editingId: string | undefined
    onEdit: (message: PromptEntry) => void
    onSteer: (entry_id: string) => Promise<unknown>
    onMove: (entry_id: string, position: number) => Promise<unknown>
    onRemove: (entry_id: string) => Promise<unknown>
    onRelease: () => Promise<unknown>
    onFocusComposer: () => void
}

export function WaitingMessagesConnected({
    session,
    workspace,
    editingId,
    onEdit,
    onSteer,
    onMove,
    onRemove,
    onRelease,
    onFocusComposer,
}: WaitingMessagesConnectedProps) {
    const messages = waitingMessages(session.entries)
    const [focusedId, setFocusedId] = useState<string>()
    const isWorking = session.status === "running"
    const isClosed = session.status === "closed"
    const isRunnerUp = isRunnerOnline(session.runner)

    const pendingFocus = useRef<PendingFocus>(undefined)
    const isMoving = useRef(false)
    const focusComposer = useEffectEvent(onFocusComposer)

    // The composer re-attaches its handle in the layout phase, so a layout effect would find it null.
    useEffect(() => {
        const pending = pendingFocus.current
        const waiting = waitingMessages(session.entries)
        if (!pending?.isDone(waiting)) return
        pendingFocus.current = undefined
        const active = document.activeElement
        if (active !== document.body && !active?.closest("[data-message-id]")) return
        const row =
            waiting.some(({ entry_id }) => entry_id === pending.focusId) &&
            document.querySelector<HTMLElement>(`[data-message-id="${pending.focusId}"]`)
        if (row) row.focus()
        else focusComposer()
    }, [session.entries])

    const settle = (request: Promise<unknown>, pending: PendingFocus) => {
        pendingFocus.current = pending
        return request.catch((failure) => {
            pendingFocus.current = undefined
            reportFailure(failure)
        })
    }

    const contextOf = (message: PromptEntry): WaitingMessageContext => {
        const { entry_id, steer } = message
        const index = messages.findIndex((candidate) => candidate.entry_id === entry_id)
        const nextId = messages[index + 1]?.entry_id
        const isSteering = steer === "requested" && isWorking && isRunnerUp
        return {
            canSteer: isWorking && isRunnerUp && steer !== "requested" && entry_id !== editingId,
            canEdit: !isSteering && editingId === undefined,
            canRemove: !isSteering && entry_id !== editingId,
            isFirst: index === 0,
            isLast: index === messages.length - 1,
            steer: () =>
                void settle(onSteer(entry_id), {
                    focusId: nextId,
                    isDone: (waiting) => waiting.find((m) => m.entry_id === entry_id)?.steer !== null,
                }),
            edit: () => onEdit(message),
            move: (offset) => {
                if (isMoving.current) return
                isMoving.current = true
                void settle(onMove(entry_id, index + offset), {
                    focusId: entry_id,
                    isDone: (waiting) => waiting.findIndex((m) => m.entry_id === entry_id) === index + offset,
                }).then(() => {
                    isMoving.current = false
                })
            },
            remove: () =>
                void settle(onRemove(entry_id), {
                    focusId: nextId,
                    isDone: (waiting) => !waiting.some((m) => m.entry_id === entry_id),
                }),
        }
    }

    const focused = messages.find((message) => message.entry_id === focusedId)
    const focusedContext = focused && !isClosed ? contextOf(focused) : undefined

    return (
        <>
            {focusedContext && <WaitingMessageCommands waitingMessage={focusedContext} />}
            <WaitingMessages
                messages={messages}
                runner={session.runner}
                isAssistant={session.is_assistant}
                agentName={agentNameOf(session)}
                workspace={workspace}
                editingId={isClosed ? undefined : editingId}
                isWorking={isWorking}
                getActions={(message) =>
                    isClosed ? [] : commandActions(WAITING_MESSAGE_COMMAND_IDS, { waitingMessage: contextOf(message) })
                }
                isClosed={isClosed}
                isHeld={!isClosed && isQueueHeld(session.entries)}
                onRelease={() => void onRelease().catch(reportFailure)}
                onFocusChange={setFocusedId}
            />
        </>
    )
}
