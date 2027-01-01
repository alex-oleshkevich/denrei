import { Composer, type ComposerDraft, type ComposerHandle } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import {
    type ReactElement,
    type ReactNode,
    type Ref,
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useRef,
    useState,
} from "react"
import { commandActions, commands, usePageCommandContext, useRunCommand } from "@/commands"
import type { SendMode } from "@/commands/registry"
import { ApiError } from "@/lib/api"
import { sessionDraft } from "@/lib/carried-text"
import { PromptAttachments } from "./PromptAttachments"
import { agentNameOf, isRunnerOnline, type PromptEntry, type SendInput, type SessionDetail } from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

const SEND_MODE_KEY = "session-send-mode"
const SEND_COMMAND_IDS = { queue: "session-send-queue", steer: "session-send-steer" } as const
const SEND_MENU_IDS = [SEND_COMMAND_IDS.queue, SEND_COMMAND_IDS.steer]
const NOT_FOUND = 404
const CONFLICT = 409

const sendTitle = (mode: SendMode) => commands.find(({ id }) => id === SEND_COMMAND_IDS[mode])?.title

const isMessageGone = (error: unknown) =>
    error instanceof ApiError && (error.status === NOT_FOUND || error.status === CONFLICT)

function readSendMode(): SendMode {
    try {
        return localStorage.getItem(SEND_MODE_KEY) === "steer" ? "steer" : "queue"
    } catch {
        return "queue"
    }
}

function useSendMode() {
    const [mode, setMode] = useState(readSendMode)
    const remember = (next: SendMode) => {
        setMode(next)
        try {
            localStorage.setItem(SEND_MODE_KEY, next)
        } catch {
            // storage unavailable (private mode): the choice lasts for this view only
        }
    }
    return [mode, remember] as const
}

export type SessionDockHandle = { focus(): void; fill(text: string): void }

export type SessionDockProps = {
    session: SessionDetail
    workspace: string
    newSession: { label: string; render: ReactElement }
    editing: PromptEntry | undefined
    onSend: (input: SendInput) => Promise<void>
    onUpdate: (entry_id: string, input: SendInput) => Promise<void>
    onEditEnd: () => void
    /** What the message is about, above the text. */
    context?: ReactNode
    draft?: ComposerDraft
    ref?: Ref<SessionDockHandle>
}

export function SessionDock({
    session,
    workspace,
    newSession,
    editing,
    onSend,
    onUpdate,
    onEditEnd,
    context,
    draft,
    ref,
}: SessionDockProps) {
    const isMobile = useIsMobile()
    const runCommand = useRunCommand()
    const files = useAttachments(workspace)
    const queryClient = useQueryClient()
    const composer = useRef<ComposerHandle>(null)
    const draftText = useRef<string>(undefined)
    const modeOnce = useRef<SendMode>(undefined)
    const [mode, remember] = useSendMode()
    const canChooseMode = session.status === "running" && isRunnerOnline(session.runner) && !editing
    const hasLostEditedMessage =
        editing !== undefined &&
        !session.entries.some(({ entry_id, sent_at }) => entry_id === editing.entry_id && sent_at === null)

    useImperativeHandle(ref, () => ({
        focus: () => composer.current?.focus(),
        fill: (text) => composer.current?.fill(text),
    }))

    const finishEdit = (...kept: string[]) => {
        onEditEnd()
        const saved = draftText.current
        if (saved === undefined) return
        draftText.current = undefined
        composer.current?.setText([...kept, saved].filter(Boolean).join("\n\n"))
        composer.current?.focus()
        files.restore()
    }

    const keepEditedText = () => finishEdit(composer.current?.getText() ?? "")

    const sendOnce = (next: SendMode) => {
        modeOnce.current = next
        composer.current?.submit()
        modeOnce.current = undefined
    }

    const sessionSend = canChooseMode ? { mode, send: sendOnce } : undefined
    const cancelEdit = () => finishEdit()
    const sessionEdit = editing ? { cancel: cancelEdit } : undefined
    usePageCommandContext({ sessionSend, sessionEdit })

    const startEdit = useEffectEvent((message: PromptEntry) => {
        if (!composer.current) return
        draftText.current ??= composer.current.getText()
        files.stash()
        composer.current.setText(message.text)
        files.load(message.attachments)
        composer.current.focus()
    })

    const loseEdit = useEffectEvent(() => {
        toast.add({ title: "The agent took this message while you edited it.", type: "error" })
        keepEditedText()
    })

    useEffect(() => {
        if (editing) startEdit(editing)
    }, [editing])

    useEffect(() => {
        if (hasLostEditedMessage) loseEdit()
    }, [hasLostEditedMessage])

    if (session.status === "closed") {
        return (
            <div className="flex items-center justify-between gap-3 rounded-card border border-line-secondary bg-panel p-card text-fg-secondary text-ui">
                <p>This session is closed.</p>
                <Button variant="ghost" nativeButton={false} render={newSession.render}>
                    <Plus />
                    {newSession.label}
                </Button>
            </div>
        )
    }

    const sendModeTitle = canChooseMode ? sendTitle(mode) : undefined
    // An edit keeps what its message was sent with.
    const shownContext = editing ? undefined : context

    const submit = async (text: string) => {
        const input = { text, file_ids: files.fileIds }
        if (editing) {
            try {
                await onUpdate(editing.entry_id, input)
            } catch (error) {
                if (isMessageGone(error)) keepEditedText()
                throw error
            }
            finishEdit()
            return
        }
        await onSend(canChooseMode ? { ...input, mode: modeOnce.current ?? mode } : input)
        files.clear()
    }

    return (
        <Composer
            ref={composer}
            draft={editing ? undefined : sessionDraft(queryClient, session.session_id, draft)}
            aria-label="Message"
            placeholder={isMobile ? "Reply…" : `Reply to ${agentNameOf(session)}…`}
            canSubmit={!files.isUploading && !files.hasProblem}
            onSubmit={submit}
            sendLabel={editing ? "Update message" : sendModeTitle}
            showsSendLabel={editing !== undefined}
            sendMenu={
                canChooseMode
                    ? () =>
                          commandActions(SEND_MENU_IDS, {
                              sessionSend: {
                                  mode,
                                  send: (next) => {
                                      remember(next)
                                      sendOnce(next)
                                  },
                              },
                          })
                    : undefined
            }
            onCancel={editing ? cancelEdit : undefined}
            onStop={isMobile && session.status === "running" && !editing ? () => runCommand("session-stop") : undefined}
            attachments={
                (shownContext || files.attachments.length > 0) && (
                    <>
                        {shownContext}
                        {files.attachments.length > 0 && (
                            <PromptAttachments
                                workspace={workspace}
                                attachments={files.attachments}
                                onRemove={files.remove}
                            />
                        )}
                    </>
                )
            }
            onAddFiles={session.is_assistant ? undefined : files.add}
            accept={ATTACHMENT_ACCEPT}
            commands={session.commands}
        />
    )
}
