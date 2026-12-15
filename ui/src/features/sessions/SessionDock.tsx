import { Composer } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useState } from "react"
import { type SessionPickerKind, usePageCommandContext } from "@/commands"
import { PromptAttachments } from "./PromptAttachments"
import { ChoiceChip } from "./SessionChips"
import {
    agentNameOf,
    isRunnerOffline,
    isRunnerOnline,
    type RunnerChoice,
    type SendInput,
    type SessionDetail,
    type SessionOptions,
} from "./sessions-data"
import { ATTACHMENT_ACCEPT, useAttachments } from "./use-attachments"

export type SessionDockProps = {
    session: SessionDetail
    workspace: string
    runnerChoice: RunnerChoice | undefined
    onSend: (input: SendInput) => Promise<void>
    onSetOptions: (options: SessionOptions) => void
}

export function SessionDock({ session, workspace, runnerChoice, onSend, onSetOptions }: SessionDockProps) {
    const files = useAttachments(workspace)
    const [openPicker, setOpenPicker] = useState<SessionPickerKind | null>(null)
    const canSetOptions = session.status !== "closed" && isRunnerOnline(session.runner)
    const offlineReason = isRunnerOffline(session.runner) ? `${session.runner?.name} is offline.` : undefined
    usePageCommandContext({ sessionOptions: canSetOptions ? { openPicker: setOpenPicker } : undefined })

    if (session.status === "closed") {
        return (
            <div className="flex items-center justify-between gap-3 rounded-card border border-line-secondary bg-panel p-card text-fg-secondary text-ui">
                <p>This session is closed.</p>
                <Button variant="ghost" render={<Link to="/$workspace/sessions/new" params={{ workspace }} />}>
                    <Plus />
                    New session
                </Button>
            </div>
        )
    }

    const { model, effort } = session

    return (
        <Composer
            aria-label="Message"
            placeholder={`Reply to ${agentNameOf(session)}…`}
            canSubmit={!files.isUploading && !files.hasProblem}
            onSubmit={async (text) => {
                await onSend({ text, file_ids: files.fileIds })
                files.clear()
            }}
            attachments={
                files.attachments.length > 0 && (
                    <PromptAttachments attachments={files.attachments} onRemove={files.remove} />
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
