import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { useStore } from "@tanstack/react-form"
import { useRef } from "react"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64

export type NewAgentDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    onCreate: (name: string) => Promise<unknown>
}

export function NewAgentDialog({ open, onOpenChange, onCreate }: NewAgentDialogProps) {
    const form = useApiForm({
        defaultValues: { name: "" },
        submit: async ({ name }) => {
            await onCreate(name.trim())
            close()
        },
    })
    const close = () => {
        form.reset()
        onOpenChange(false)
    }
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <DialogShell
            open={open}
            onOpenChange={(next) => (next ? onOpenChange(true) : close())}
            title="New agent"
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Creating…" : "Create agent", disabled: isSubmitting }}
            initialFocus={nameRef}
        >
            <form.AppField name="name">
                {(field) => <field.TextField label="Name" maxLength={MAX_NAME_LENGTH} ref={nameRef} />}
            </form.AppField>
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
