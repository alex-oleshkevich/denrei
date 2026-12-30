import { TextField } from "@denrei/kit/components/app/auth-fields"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { SettingsBox, SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { useState } from "react"
import { type ProjectAccess, ProjectAccessField, type ProjectData } from "@/features/projects"
import { WebhookEventsField } from "./WebhookEventsField"
import type { NewWebhook, Webhook } from "./webhooks-data"

const FIELDS = ["name", "url", "project_ids", "events"]

export type WebhookFormProps = {
    /** The webhook to edit; a new webhook when not set. */
    webhook?: Webhook
    projects: readonly ProjectData[]
    isSubmitting?: boolean
    /** The failed request, if any: its field messages show on their fields. */
    error?: unknown
    onSubmit: (input: NewWebhook) => void
    onCancel: () => void
}

export function WebhookForm({ webhook, projects, isSubmitting = false, error, onSubmit, onCancel }: WebhookFormProps) {
    const [name, setName] = useState(webhook?.name ?? "")
    const [url, setUrl] = useState(webhook?.url ?? "")
    const [projectIds, setProjectIds] = useState<ProjectAccess>(webhook?.project_ids ?? null)
    const [events, setEvents] = useState<string[]>(webhook?.events ?? [])
    const errors = apiFormErrors(error, FIELDS)
    const canSubmit =
        Boolean(name.trim() && url.trim()) && events.length > 0 && projectIds?.length !== 0 && !isSubmitting

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault()
                if (canSubmit) onSubmit({ name: name.trim(), url: url.trim(), project_ids: projectIds, events })
            }}
        >
            <SettingsGroup title="General">
                <SettingsBox className="gap-4 px-4 py-4 [&>*+*]:border-t-0">
                    <TextField
                        label="Name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        readOnly={isSubmitting}
                        error={errors.fields.name}
                        placeholder="Deploy bot"
                        autoFocus={!webhook}
                    />
                    <TextField
                        label="Address"
                        type="url"
                        value={url}
                        onChange={(event) => setUrl(event.target.value)}
                        readOnly={isSubmitting}
                        error={errors.fields.url}
                        placeholder="https://hooks.example.com/denrei"
                    />
                    <Field group label="Projects">
                        <ProjectAccessField
                            projects={projects}
                            value={projectIds}
                            onChange={setProjectIds}
                            error={errors.fields.project_ids}
                        />
                    </Field>
                </SettingsBox>
            </SettingsGroup>
            <WebhookEventsField value={events} onChange={setEvents} error={errors.fields.events} />
            {errors.form && <FieldError className="mt-6 px-4 max-md:px-0">{errors.form}</FieldError>}
            <footer className="sticky bottom-0 mt-6 flex justify-end gap-2 border-line-secondary border-t bg-settings-panel py-4 max-md:mx-[calc(var(--settings-gutter,0px)*-1)] max-md:px-(--settings-gutter)">
                <Button variant="ghost" type="button" disabled={isSubmitting} onClick={onCancel}>
                    Cancel
                </Button>
                <Button type="submit" disabled={!canSubmit}>
                    {webhook ? (isSubmitting ? "Saving…" : "Save") : isSubmitting ? "Creating…" : "Create webhook"}
                </Button>
            </footer>
        </form>
    )
}
