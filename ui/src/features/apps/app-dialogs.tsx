import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { DatePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { FieldError } from "@denrei/kit/components/ui/field"
import { cn } from "@denrei/kit/lib/utils"
import { useStore } from "@tanstack/react-form"
import { CalendarDays } from "lucide-react"
import { useId, useRef } from "react"
import { formatDay, localToday } from "@/lib/dates"
import type { AppData } from "./AppsSection"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64
const MAX_VERSION_LENGTH = 64

export type AppDialogProps = {
    /** The app to rename; without it the dialog creates one. */
    app?: AppData
    onSubmit: (name: string) => Promise<unknown>
    onClose: () => void
}

export function AppDialog({ app, onSubmit, onClose }: AppDialogProps) {
    const form = useApiForm({
        defaultValues: { name: app?.name ?? "" },
        submit: async ({ name }) => {
            await onSubmit(name.trim())
            onClose()
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const [idleLabel, busyLabel] = app ? ["Save", "Saving…"] : ["Create app", "Creating…"]
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={app ? "Rename app" : "New app"}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? busyLabel : idleLabel, disabled: isSubmitting }}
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

export type SetVersionInput = { version: string; released_on: string }

export type SetVersionDialogProps = {
    app: AppData
    onSubmit: (input: SetVersionInput) => Promise<unknown>
    onClose: () => void
}

/** The later of today and the live date, so a correction always becomes the live version. */
const defaultReleasedOn = (live_released_on: string | null) => {
    const today = localToday()
    return live_released_on && live_released_on > today ? live_released_on : today
}

export function SetVersionDialog({ app, onSubmit, onClose }: SetVersionDialogProps) {
    const defaultDay = defaultReleasedOn(app.live_released_on)
    const form = useApiForm({
        defaultValues: { version: "", released_on: defaultDay },
        submit: async ({ version, released_on }) => {
            await onSubmit({ version: version.trim(), released_on })
            onClose()
        },
    })
    const isSubmitting = useStore(form.store, (state) => state.isSubmitting)
    const versionRef = useRef<HTMLInputElement>(null)
    const dateErrorId = useId()

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="Set live version"
            description={`Record the version of “${app.name}” that is live. To fix a wrong version, record the right one.`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => submitApiForm(form)}
            primary={{ label: isSubmitting ? "Saving…" : "Set version", disabled: isSubmitting }}
            initialFocus={versionRef}
        >
            <form.AppField name="version">
                {(field) => (
                    <field.TextField
                        label="Version"
                        placeholder="3.2.0"
                        maxLength={MAX_VERSION_LENGTH}
                        spellCheck={false}
                        ref={versionRef}
                    />
                )}
            </form.AppField>
            <form.AppField name="released_on">
                {(field) => {
                    const day = formatDay(field.state.value)
                    const [error] = field.state.meta.errors
                    return (
                        <Field
                            label="Release date"
                            hint="Defaults to today, or to the live date when that is later."
                            group
                        >
                            <DatePicker
                                value={field.state.value}
                                onChange={(next) => field.handleChange(next ?? defaultDay)}
                                clearLabel="Reset to the default date"
                            >
                                <Chip
                                    aria-label={`Release date: ${day}`}
                                    aria-invalid={error !== undefined || undefined}
                                    aria-describedby={error !== undefined ? dateErrorId : undefined}
                                    icon={<CalendarDays />}
                                    label={day}
                                    className={cn(error !== undefined && "border-error")}
                                />
                            </DatePicker>
                            {error !== undefined && <FieldError id={dateErrorId}>{String(error)}</FieldError>}
                        </Field>
                    )
                }}
            </form.AppField>
            <form.AppForm>
                <form.FormError />
            </form.AppForm>
        </DialogShell>
    )
}
