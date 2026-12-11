import { Composer } from "@denrei/kit/components/app/composer"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { PromptAttachments } from "./PromptAttachments"
import { ChoiceChip } from "./SessionChips"
import {
    agentNameOf,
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

function hintFor(session: SessionDetail) {
    const agentName = agentNameOf(session)
    if (!isRunnerOnline(session.runner)) return `${agentName} is offline. Your prompt goes when it connects.`
    if (session.status === "running") return `${agentName} is working. Your message waits until it finishes.`
    if (session.status === "asking") return `${agentName} is waiting for approval above.`
    return undefined
}

export function SessionDock({ session, workspace, runnerChoice, onSend, onSetOptions }: SessionDockProps) {
    const files = useAttachments(workspace)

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
    const isOnline = isRunnerOnline(session.runner)

    return (
        <Composer
            aria-label="Message"
            placeholder={`Reply to ${agentNameOf(session)}…`}
            canSubmit={!files.isUploading}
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
                        disabled={!isOnline}
                        onChange={(next) => onSetOptions({ model: next, effort })}
                    />
                    <ChoiceChip
                        title="Effort"
                        defaultLabel="Default effort"
                        choices={runnerChoice?.efforts ?? []}
                        value={effort}
                        disabled={!isOnline}
                        onChange={(next) => onSetOptions({ model, effort: next })}
                    />
                </>
            }
            hint={hintFor(session)}
        />
    )
}
