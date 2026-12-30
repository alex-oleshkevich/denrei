import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { useRef, useState } from "react"
import { MOCKUP_NAME_MAX_LENGTH } from "./mockups-data"

const DIALOG_WIDTH_PX = 420

export type RenameMockupDialogProps = {
    title?: string
    name: string
    /** Resolves to nothing when it did not go through. */
    onRename: (name: string) => Promise<unknown>
    onClose: () => void
}

export function RenameMockupDialog({
    title = "Rename mockup",
    name: initialName,
    onRename,
    onClose,
}: RenameMockupDialogProps) {
    const [name, setName] = useState(initialName)
    const field = useRef<HTMLInputElement>(null)
    const [isSaving, setSaving] = useState(false)
    const save = async () => {
        if (isSaving) return
        setSaving(true)
        if (name.trim() === initialName || (await onRename(name.trim()))) return onClose()
        setSaving(false)
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={title}
            width={DIALOG_WIDTH_PX}
            compact
            initialFocus={field}
            onSubmit={() => void save()}
            primary={{ label: "Rename", disabled: !name.trim() }}
        >
            <TextField
                ref={field}
                label="Name"
                value={name}
                maxLength={MOCKUP_NAME_MAX_LENGTH}
                autoComplete="off"
                onFocus={(event) => event.target.select()}
                onChange={(event) => setName(event.target.value)}
            />
        </DialogShell>
    )
}
