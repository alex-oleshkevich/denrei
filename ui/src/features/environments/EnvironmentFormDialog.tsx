import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { FieldError } from "@denrei/kit/components/ui/field"
import { type ReactNode, useRef, useState } from "react"
import type { EnvironmentInput } from "./environments-data"

const DIALOG_WIDTH_PX = 520
const MAX_NAME_LENGTH = 60
const MAX_URL_LENGTH = 2048

export type EnvironmentFormDialogProps = {
    /** The environment to edit; a new one when unset. */
    environment?: EnvironmentInput
    isPending?: boolean
    error?: Error | null
    onSubmit: (input: EnvironmentInput) => void
    onClose: () => void
    crumb?: ReactNode
    children?: ReactNode
}

export function EnvironmentFormDialog({
    environment,
    isPending,
    error,
    onSubmit,
    onClose,
    crumb,
    children,
}: EnvironmentFormDialogProps) {
    const [name, setName] = useState(environment?.name ?? "")
    const [url, setUrl] = useState(environment?.url ?? "")
    const nameRef = useRef<HTMLInputElement>(null)
    const errors = apiFormErrors(error, ["name", "url"])

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={environment ? `Edit ${environment.name}` : "New environment"}
            crumb={crumb}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onSubmit({ name: name.trim(), url: url.trim() || null })}
            initialFocus={nameRef}
            primary={{
                label: isPending ? "Saving…" : environment ? "Save" : "Create environment",
                disabled: !name.trim() || isPending,
            }}
        >
            <TextField
                ref={nameRef}
                label="Name"
                placeholder="For example, Staging"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                error={errors.fields.name}
                required
            />
            <TextField
                label="URL (optional)"
                type="url"
                placeholder="https://staging.example.com"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                maxLength={MAX_URL_LENGTH}
                spellCheck={false}
                autoComplete="off"
                error={errors.fields.url}
            />
            {children}
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}
