import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { RowMenu, type RowMenuAction } from "@denrei/kit/components/app/row-menu"
import { ShowMore } from "@denrei/kit/components/app/show-more"
import { AttachmentGroup } from "@denrei/kit/components/ui/attachment"
import { Bubble, BubbleContent } from "@denrei/kit/components/ui/bubble"
import { Button } from "@denrei/kit/components/ui/button"
import { Message, MessageContent, MessageHeader } from "@denrei/kit/components/ui/message"
import { CircleX } from "lucide-react"
import { type ComponentProps, memo, useCallback } from "react"
import { OVERLAY_SELECTOR } from "@/commands"
import { withContextMenu } from "@/hoc/withContextMenu"
import { ago } from "@/lib/dates"
import { isRunnerOnline, type PromptEntry, type RunnerRef } from "./sessions-data"
import { PromptFile } from "./timeline-items"

const CLAMPED_LINES = 3

export type WaitingMessagesProps = {
    messages: readonly PromptEntry[]
    runner: RunnerRef | null
    isAssistant?: boolean
    agentName: string
    workspace: string
    editingId: string | undefined
    isWorking: boolean
    isClosed: boolean
    isHeld: boolean
    onRelease: () => void
    getActions: (message: PromptEntry) => readonly RowMenuAction[]
    onFocusChange: (entry_id: string | undefined) => void
}

type WaitingRowProps = Omit<ComponentProps<"li">, "children"> &
    Pick<WaitingMessagesProps, "workspace" | "getActions" | "onFocusChange"> & {
        message: PromptEntry
        isEditing: boolean
        isLocked: boolean
        hasMenu: boolean
    }

function RowStatus({ message, isEditing, isLocked }: Pick<WaitingRowProps, "message" | "isEditing" | "isLocked">) {
    if (isEditing) return <p className="text-right text-fg-secondary text-ui">Editing below.</p>
    if (message.steer === "refused")
        return (
            <p className="flex items-center justify-end gap-1.5 text-error text-ui">
                <CircleX aria-hidden className="size-3.5 shrink-0" />
                Could not steer. It stays in the queue.
            </p>
        )
    if (isLocked) return <p className="text-right text-fg-secondary text-ui">Steering…</p>
    return null
}

function WaitingRow({
    message,
    workspace,
    isEditing,
    isLocked,
    hasMenu,
    getActions,
    onFocusChange,
    ...rowProps
}: WaitingRowProps) {
    const menuActions = useCallback(() => getActions(message), [getActions, message])

    return (
        <li
            {...rowProps}
            data-message-id={message.entry_id}
            tabIndex={isLocked ? undefined : 0}
            onFocus={(event) => {
                if (event.target === event.currentTarget) onFocusChange(message.entry_id)
            }}
            onBlur={(event) => {
                if (event.target !== event.currentTarget) return
                const overlay = (event.relatedTarget as Element | null)?.closest(OVERLAY_SELECTOR)
                if (overlay && !overlay.contains(event.currentTarget)) return
                onFocusChange(undefined)
            }}
            className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
            <Message align="end">
                <MessageContent>
                    <MessageHeader className="justify-end gap-2">
                        {hasMenu && (
                            <RowMenu
                                label="Message actions"
                                getActions={menuActions}
                                className="relative z-10 -my-3.5"
                            />
                        )}
                        <Person person={{ name: message.author.name, hue: hueFor(message.author.user_id) }} size={16} />
                        {message.author.name}
                        <span className="font-normal">{ago(message.at)}</span>
                    </MessageHeader>
                    <Bubble align="end" variant="muted">
                        <BubbleContent className="border-dashed border-fg-quaternary">
                            <ShowMore lines={CLAMPED_LINES} className="whitespace-pre-wrap break-words">
                                {message.text}
                            </ShowMore>
                        </BubbleContent>
                    </Bubble>
                    {message.attachments.length > 0 && (
                        <AttachmentGroup className="items-start justify-end">
                            {message.attachments.map((file) => (
                                <PromptFile key={file.file_id} file={file} workspace={workspace} />
                            ))}
                        </AttachmentGroup>
                    )}
                    <RowStatus message={message} isEditing={isEditing} isLocked={isLocked} />
                </MessageContent>
            </Message>
        </li>
    )
}

const MenuRow = withContextMenu(WaitingRow, ({ message, getActions }) => getActions(message))

export const WaitingMessages = memo(function WaitingMessages({
    messages,
    runner,
    isAssistant,
    agentName,
    workspace,
    editingId,
    isWorking,
    isClosed,
    isHeld,
    onRelease,
    getActions,
    onFocusChange,
}: WaitingMessagesProps) {
    if (messages.length === 0) return null

    return (
        <div className="@container flex flex-col gap-3">
            <ul
                aria-label="Waiting messages"
                className="-m-2 flex max-h-[40vh] flex-col gap-4 overflow-x-hidden overflow-y-auto p-2 max-md:-mt-3.5 max-md:pt-3.5"
            >
                {messages.map((message) => {
                    const isLocked = message.steer === "requested" && isWorking && isRunnerOnline(runner)
                    const hasMenu = !isLocked && getActions(message).length > 0
                    const Row = hasMenu ? MenuRow : WaitingRow
                    return (
                        <Row
                            key={message.entry_id}
                            message={message}
                            workspace={workspace}
                            isEditing={message.entry_id === editingId}
                            isLocked={isLocked}
                            hasMenu={hasMenu}
                            getActions={getActions}
                            onFocusChange={onFocusChange}
                        />
                    )
                })}
            </ul>
            {isHeld && (
                <div className="flex flex-wrap items-center justify-end gap-x-3">
                    <p className="text-fg-secondary text-ui">Held after the stop.</p>
                    <Button variant="outline" size="sm" onClick={onRelease}>
                        Send waiting messages
                    </Button>
                </div>
            )}
            {!isClosed && !isAssistant && !isRunnerOnline(runner) && (
                <p className="text-right text-fg-secondary text-ui">{`Waiting for ${agentName}'s runner.`}</p>
            )}
        </div>
    )
})
