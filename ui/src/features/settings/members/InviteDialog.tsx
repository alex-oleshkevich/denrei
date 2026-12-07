import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field, inputClass } from "@denrei/kit/components/app/settings/controls"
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
}

export function InviteDialog({ open, onOpenChange, onInvite }: InviteDialogProps) {
    // Mounted only while open, so every opening starts with an empty form.
    return open ? <InviteForm onClose={() => onOpenChange(false)} onInvite={onInvite} /> : null
}

type EmailsFieldProps = {
    error?: string
    onEmailsChange: (emails: string[]) => void
    textareaRef: RefObject<HTMLTextAreaElement | null>
}

/** Owns the typed text so a keystroke re-renders only this field; the form hears about changes in the address list. */
function EmailsField({ error, onEmailsChange, textareaRef }: EmailsFieldProps) {
    const [text, setText] = useState("")
    const invalid = parseEmails(text).filter((email) => !EMAIL.test(email))

    const change = (next: string) => {
        setText(next)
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
                className={cn(inputClass, "h-auto resize-none py-1.5")}
            />
        </Field>
    )
}

type InviteFormProps = { onClose: () => void; onInvite: InviteDialogProps["onInvite"] }

function InviteForm({ onClose, onInvite }: InviteFormProps) {
    const [emails, setEmails] = useState<string[]>([])
    const [role, setRole] = useState<InviteRole>("member")
    const [error, setError] = useState<string>()
    const [sending, setSending] = useState(false)
    const emailsRef = useRef<HTMLTextAreaElement>(null)
    const valid = emails.length > 0 && emails.every((email) => EMAIL.test(email))

    const send = async () => {
        setSending(true)
        setError(undefined)
        try {
            await onInvite(emails, role)
            onClose()
        } catch (failure) {
            setError(failure instanceof ApiError ? (failure.fields.emails ?? failure.message) : NETWORK_ERROR_MESSAGE)
            setSending(false)
        }
    }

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
            initialFocus={emailsRef}
        >
            <EmailsField
                textareaRef={emailsRef}
                error={error}
                onEmailsChange={(next) => setEmails((prev) => (prev.join() === next.join() ? prev : next))}
            />
            <Field label="Role">
                <select
                    aria-label="Invite role"
                    value={role}
                    onChange={(event) => setRole(event.target.value as InviteRole)}
                    className={inputClass}
                >
                    {ROLES.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label} – {option.description}
                        </option>
                    ))}
                </select>
            </Field>
        </DialogShell>
    )
}
