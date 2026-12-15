import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { useStore } from "@tanstack/react-form"
import { useRef } from "react"
import { ProjectFields } from "./ProjectFields"
import type { ProjectInput } from "./projects-data"

export type CreateProjectDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    onCreate: (input: ProjectInput) => Promise<unknown>
}

export function CreateProjectDialog({ open, onOpenChange, onCreate }: CreateProjectDialogProps) {
    return open ? <CreateProjectForm onClose={() => onOpenChange(false)} onCreate={onCreate} /> : null
}

type CreateProjectFormProps = { onClose: () => void; onCreate: CreateProjectDialogProps["onCreate"] }

function CreateProjectForm({ onClose, onCreate }: CreateProjectFormProps) {
    const form = useApiForm<ProjectInput>({
        defaultValues: { name: "", key: "", hue: "indigo" },
        submit: async (values) => {
            await onCreate(values)
            onClose()
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title="New project"
            description="Projects group issues. Everyone in the workspace can see them."
            width={520}
            initialFocus={nameRef}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Creating…" : "Create project", disabled: isSubmitting }}
        >
            <ProjectFields
                form={form}
                keyHint="Prefix of issue keys, such as PAY-123."
                deriveKeyFromName
                nameRef={nameRef}
            />
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
