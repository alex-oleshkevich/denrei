import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { apiErrorMessage } from "@/lib/api"

type EditableConnection = {
    connection_id: string
    name: string | null
    client_name: string | null
    project_ids: string[] | null
}

export type EditProjectsDialogProps = {
    connection: EditableConnection | undefined
    projects: readonly ProjectData[]
    onClose: () => void
    onSave: (connection_id: string, project_ids: ProjectAccess) => Promise<void>
}

export function EditProjectsDialog({ connection, projects, onClose, onSave }: EditProjectsDialogProps) {
    return connection ? (
        <EditProjectsForm
            key={connection.connection_id}
            connection={connection}
            projects={projects}
            onClose={onClose}
            onSave={onSave}
        />
    ) : null
}

type EditProjectsFormProps = Omit<EditProjectsDialogProps, "connection"> & { connection: EditableConnection }

function EditProjectsForm({ connection, projects, onClose, onSave }: EditProjectsFormProps) {
    const [projectAccess, setProjectAccess] = useState<ProjectAccess>(
        connection.project_ids?.filter((id) => projects.some((project) => project.project_id === id)) ?? null,
    )
    const [error, setError] = useState<string>()
    const [saving, setSaving] = useState(false)

    const save = async () => {
        setSaving(true)
        setError(undefined)
        try {
            await onSave(connection.connection_id, projectAccess)
            onClose()
        } catch (failure) {
            setError(apiErrorMessage(failure, "project_ids"))
            setSaving(false)
        }
    }

    return (
        <DialogShell
            open
            onOpenChange={(next) => !next && onClose()}
            title={`Projects for ${connection.client_name ?? connection.name ?? "this connection"}`}
            width={480}
            onSubmit={save}
            primary={{ label: saving ? "Saving…" : "Save", disabled: saving || projectAccess?.length === 0 }}
        >
            <Field group label="Projects">
                <ProjectAccessField
                    projects={projects}
                    value={projectAccess}
                    onChange={setProjectAccess}
                    error={error}
                />
            </Field>
        </DialogShell>
    )
}
