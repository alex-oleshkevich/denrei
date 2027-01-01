import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CopyButton } from "@denrei/kit/components/app/copy-button"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { inputClass } from "@denrei/kit/components/app/settings/controls"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import type { CommandContext } from "@/commands"
import { showError, type Webhook, type Webhooks } from "./webhooks-data"

const DIALOG_WIDTH_PX = 480

export type WebhookSecretDialogProps = { secret: string; onClose: () => void }

export function WebhookSecretDialog({ secret, onClose }: WebhookSecretDialogProps) {
    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="Copy the signing secret"
            width={DIALOG_WIDTH_PX}
            secondary={false}
            primary={{ label: "Done", onClick: onClose }}
        >
            <p className="text-fg-secondary text-ui">It can't be shown again. Store it in a secret manager.</p>
            <div className="flex items-center gap-controls-1.5">
                <input readOnly aria-label="Signing secret" value={secret} className={`${inputClass} font-mono`} />
                <CopyButton text={secret} what="secret" />
            </div>
        </DialogShell>
    )
}

type WebhookDialog = { kind: "replace" | "remove"; webhook: Webhook } | { kind: "secret"; secret: string }

/** A webhook's secret and delete dialogs, and its commands. */
export function useWebhookDialogs(workspace: string, webhooks: Webhooks, onRemove?: () => void) {
    const navigate = useNavigate()
    const [dialog, setDialog] = useState<WebhookDialog>()
    const close = () => setDialog(undefined)
    const showSecret = (secret: string) => setDialog({ kind: "secret", secret })

    const commandsFor = (webhook: Webhook): NonNullable<CommandContext["webhook"]> => ({
        isEnabled: webhook.is_enabled,
        edit: () =>
            void navigate({
                to: "/$workspace/settings/webhooks/$webhook_id/edit",
                params: { workspace, webhook_id: webhook.webhook_id },
            }),
        sendTest: () => webhooks.sendTest(webhook),
        setEnabled: (is_enabled) => webhooks.setEnabled(webhook, is_enabled),
        replaceSecret: () => setDialog({ kind: "replace", webhook }),
        remove: () => setDialog({ kind: "remove", webhook }),
    })

    const dialogs = dialog && (
        <>
            {dialog.kind === "secret" && <WebhookSecretDialog secret={dialog.secret} onClose={close} />}
            {dialog.kind !== "secret" && (
                <>
                    <ConfirmDialog
                        open={dialog.kind === "replace"}
                        onOpenChange={(next) => !next && close()}
                        title={`Replace the signing secret of ${dialog.webhook.name}?`}
                        description="The old secret stops working at once, also for messages waiting to be sent again."
                        confirmLabel="Replace"
                        onConfirm={() => void webhooks.replaceSecret(dialog.webhook).then(showSecret, showError)}
                    />
                    <ConfirmDialog
                        open={dialog.kind === "remove"}
                        onOpenChange={(next) => !next && close()}
                        title={`Delete ${dialog.webhook.name}?`}
                        description="Denrei stops sending to it at once, and its deliveries are deleted."
                        confirmLabel="Delete"
                        onConfirm={() => {
                            onRemove?.()
                            webhooks.remove(dialog.webhook)
                        }}
                    />
                </>
            )}
        </>
    )

    return { commandsFor, dialogs }
}
