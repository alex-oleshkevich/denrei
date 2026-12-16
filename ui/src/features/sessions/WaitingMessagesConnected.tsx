import { toast } from "@denrei/kit/components/ui/toast"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { type CommandContext, commandActions, usePageCommandContext } from "@/commands"
import { apiErrorMessage } from "@/lib/api"
import { agentNameOf, isRunnerOnline, type PromptEntry, type SessionDetail, waitingMessages } from "./sessions-data"
import { WaitingMessages } from "./WaitingMessages"

const WAITING_MESSAGE_COMMAND_IDS = [
    "waiting-message-steer",
    "waiting-message-edit",
    "waiting-message-move-up",
    "waiting-message-move-down",
    "waiting-message-remove",
]

type WaitingMessageContext = NonNullable<CommandContext["waitingMessage"]>

const reportFailure = (failure: unknown) => toast.add({ title: apiErrorMessage(failure, "text"), type: "error" })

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
    onFocusComposer,
}: WaitingMessagesConnectedProps) {
    const messages = waitingMessages(session.entries)
    const [focusedId, setFocusedId] = useState<string>()
    const isWorking = session.status === "running"
    const isRunnerUp = isRunnerOnline(session.runner)

    const refocusId = useRef<{ entry_id: string | undefined }>(undefined)
    const isMoving = useRef(false)
    const focusComposer = useEffectEvent(onFocusComposer)

    // The composer re-attaches its handle in the layout phase, so a layout effect would find it null.
    useEffect(() => {
        const pending = refocusId.current
        if (!pending) return
        refocusId.current = undefined
        const active = document.activeElement
        if (active !== document.body && !active?.closest("[data-message-id]")) return
        const row =
            waitingMessages(session.entries).some(({ entry_id }) => entry_id === pending.entry_id) &&
            document.querySelector<HTMLElement>(`[data-message-id="${pending.entry_id}"]`)
        if (row) row.focus()
        else focusComposer()
    }, [session.entries])

    const settle = (request: Promise<unknown>, entry_id: string | undefined) =>
        request.then(() => {
            refocusId.current = { entry_id }
        }, reportFailure)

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
            steer: () => void settle(onSteer(entry_id), nextId),
            edit: () => onEdit(message),
            move: (offset) => {
                if (isMoving.current) return
                isMoving.current = true
                void settle(onMove(entry_id, index + offset), entry_id).then(() => {
                    isMoving.current = false
                })
            },
            remove: () => void settle(onRemove(entry_id), nextId),
        }
    }

    const focused = messages.find((message) => message.entry_id === focusedId)
    const focusedContext = focused && contextOf(focused)

    return (
        <>
            {focusedContext && <WaitingMessageCommands waitingMessage={focusedContext} />}
            <WaitingMessages
                messages={messages}
                runner={session.runner}
                agentName={agentNameOf(session)}
                workspace={workspace}
                editingId={editingId}
                isWorking={isWorking}
                getActions={(message) =>
                    commandActions(WAITING_MESSAGE_COMMAND_IDS, { waitingMessage: contextOf(message) })
                }
                onFocusChange={setFocusedId}
            />
        </>
    )
}
