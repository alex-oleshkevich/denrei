import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { cn } from "@denrei/kit/lib/utils"
import { type RefObject, useMemo, useRef, useState } from "react"
import { ApiError } from "@/lib/api"
import { type InviteRole, ROLES } from "./roles"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseEmails(text: string): string[] {
    return [
        ...new Set(
            text
                .split(/[\s,;]+/)
                .filter(Boolean)
                .map((email) => email.toLowerCase()),
        ),
    ]
}

export type InviteDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Sends the invites. A rejected `ApiError` shows its message in the dialog. */
    onInvite: (emails: string[], role: InviteRole) => Promise<unknown>
    /** Invites one address without sending an email and resolves to the invite link. */
    onCreateLink: (email: string, role: InviteRole) => Promise<string>
}

export function InviteDialog({ open, onOpenChange, onInvite, onCreateLink }: InviteDialogProps) {
    // Mounted only while open, so every opening starts with an empty form.
    return open ? (
        <InviteForm onClose={() => onOpenChange(false)} onInvite={onInvite} onCreateLink={onCreateLink} />
    ) : null
}

type EmailsFieldProps = {
    error?: string
    onEmailsChange: (emails: string[]) => void
    onTextChange: () => void
    textareaRef: RefObject<HTMLTextAreaElement | null>
}

/** Owns the typed text so a keystroke re-renders only this field; the form hears about changes in the address list. */
function EmailsField({ error, onEmailsChange, onTextChange, textareaRef }: EmailsFieldProps) {
    const [text, setText] = useState("")
    const invalid = parseEmails(text).filter((email) => !EMAIL.test(email))

    const change = (next: string) => {
        setText(next)
        onTextChange()
        onEmailsChange(parseEmails(next))
    }

    return (
        <Field
            label="Emails"
            hint={
                error || invalid.length ? (
                    <span className="text-error">{error ?? `Not an email: ${invalid.join(", ")}`}</span>
                ) : (
                    "Separate addresses with commas or new lines"
                )
            }
        >
            <textarea
                ref={textareaRef}
                aria-label="Email addresses"
                aria-invalid={error ? true : undefined}
                rows={3}
                value={text}
                onChange={(event) => change(event.target.value)}
                placeholder="jane@acme.dev, omar@acme.dev"
                className={cn(inputClass, "h-auto resize-none py-1.5 max-md:h-auto")}
            />
        </Field>
    )
}

type InviteFormProps = {
    onClose: () => void
    onInvite: InviteDialogProps["onInvite"]
    onCreateLink: InviteDialogProps["onCreateLink"]
}

function InviteForm({ onClose, onInvite, onCreateLink }: InviteFormProps) {
    const [emails, setEmails] = useState<string[]>([])
    const [role, setRole] = useState<InviteRole>("member")
    const [error, setError] = useState<string>()
    const [sending, setSending] = useState(false)
    const emailsRef = useRef<HTMLTextAreaElement>(null)
    const valid = emails.length > 0 && emails.every((email) => EMAIL.test(email))

    const run = async (action: () => Promise<boolean>) => {
        setSending(true)
        setError(undefined)
        try {
            if (await action()) onClose()
            else setSending(false)
        } catch (failure) {
            setError(failure instanceof ApiError ? (failure.fields.emails ?? failure.message) : NETWORK_ERROR_MESSAGE)
            setSending(false)
        }
    }

    const send = () =>
        run(async () => {
            await onInvite(emails, role)
            return true
        })

    const copyLink = () => run(async () => copyToClipboard(await onCreateLink(emails[0] ?? "", role), "invite link"))

    const label = sending ? "Sending…" : "Send invites"
    const primary = useMemo(() => ({ label, disabled: !valid || sending }), [label, valid, sending])

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="Invite members"
            width={480}
            onSubmit={send}
            primary={primary}
            footerStart={
                <Button
                    type="button"
                    variant="outline"
                    disabled={!valid || emails.length !== 1 || sending}
                    onClick={copyLink}
                >
                    Copy invite link
                </Button>
            }
            initialFocus={emailsRef}
        >
            <EmailsField
                textareaRef={emailsRef}
                error={error}
                onTextChange={() => setError(undefined)}
                onEmailsChange={(next) => setEmails((prev) => (prev.join() === next.join() ? prev : next))}
            />
            <Field group label="Role">
                <OptionSelect label="Invite role" value={role} options={ROLES} onChange={setRole} className="w-full" />
            </Field>
        </DialogShell>
    )
}
