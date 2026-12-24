import { Composer, type ComposerHandle } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Plus } from "lucide-react"
import { type ReactElement, type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react"
import { commandActions, commands, type SessionPickerKind, usePageCommandContext, useRunCommand } from "@/commands"
import type { SendMode } from "@/commands/registry"
import { ApiError } from "@/lib/api"
import { PromptAttachments } from "./PromptAttachments"
import { ChoiceChip } from "./SessionChips"
import {
    agentNameOf,
    isRunnerOffline,
    isRunnerOnline,
    type PromptEntry,
    type RunnerChoice,
    type SendInput,
    type SessionDetail,
    type SessionOptions,
} from "./sessions-data"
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
    runnerChoice: RunnerChoice | undefined
    editing: PromptEntry | undefined
    onSend: (input: SendInput) => Promise<void>
    onUpdate: (entry_id: string, input: SendInput) => Promise<void>
    onEditEnd: () => void
    onSetOptions: (options: SessionOptions) => void
    ref?: Ref<SessionDockHandle>
}

export function SessionDock({
    session,
    workspace,
    newSession,
    runnerChoice,
    editing,
    onSend,
    onUpdate,
    onEditEnd,
    onSetOptions,
    ref,
}: SessionDockProps) {
    const isMobile = useIsMobile()
    const runCommand = useRunCommand()
    const files = useAttachments(workspace)
    const composer = useRef<ComposerHandle>(null)
    const draftText = useRef<string>(undefined)
    const modeOnce = useRef<SendMode>(undefined)
    const [mode, remember] = useSendMode()
    const [openPicker, setOpenPicker] = useState<SessionPickerKind | null>(null)
    const canSetOptions = session.status !== "closed" && isRunnerOnline(session.runner)
    const canChooseMode = session.status === "running" && isRunnerOnline(session.runner) && !editing
    const offlineReason = isRunnerOffline(session.runner)
        ? `${session.runner?.name ?? "The runner"} is offline.`
        : undefined
    const hasLostEditedMessage =
        editing !== undefined &&
        !session.entries.some(({ entry_id, sent_at }) => entry_id === editing.entry_id && sent_at === null)

    useImperativeHandle(ref, () => ({
        focus: () => composer.current?.focus(),
        // Adds a ready-made prompt after what the person already typed, and never sends it.
        fill: (text) => {
            composer.current?.setText([composer.current.getText().trim(), text].filter(Boolean).join("\n\n"))
            composer.current?.focus()
        },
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

    const sessionOptions = canSetOptions ? { openPicker: setOpenPicker } : undefined
    const sessionSend = canChooseMode ? { mode, send: sendOnce } : undefined
    const cancelEdit = () => finishEdit()
    const sessionEdit = editing ? { cancel: cancelEdit } : undefined
    usePageCommandContext({ sessionOptions, sessionSend, sessionEdit })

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

    const { model, effort } = session

    const sendModeTitle = canChooseMode ? sendTitle(mode) : undefined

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
                files.attachments.length > 0 && (
                    <PromptAttachments workspace={workspace} attachments={files.attachments} onRemove={files.remove} />
                )
            }
            onAddFiles={files.add}
            accept={ATTACHMENT_ACCEPT}
            commands={session.commands}
            chips={
                <>
                    <ChoiceChip
                        title="Model"
                        defaultLabel="Default model"
                        choices={runnerChoice?.models ?? []}
                        value={model}
                        disabled={!canSetOptions}
                        disabledReason={offlineReason}
                        open={openPicker === "model"}
                        onOpenChange={(isOpen) => setOpenPicker(isOpen ? "model" : null)}
                        onChange={(next) => onSetOptions({ model: next, effort })}
                    />
                    <ChoiceChip
                        title="Effort"
                        defaultLabel="Default effort"
                        choices={runnerChoice?.efforts ?? []}
                        value={effort}
                        disabled={!canSetOptions}
                        disabledReason={offlineReason}
                        open={openPicker === "effort"}
                        onOpenChange={(isOpen) => setOpenPicker(isOpen ? "effort" : null)}
                        onChange={(next) => onSetOptions({ model, effort: next })}
                    />
                </>
            }
        />
    )
}
