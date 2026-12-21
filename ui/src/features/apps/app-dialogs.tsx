import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DateField } from "@denrei/kit/components/app/date-field"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { FieldError } from "@denrei/kit/components/ui/field"
import { localToday } from "@denrei/kit/lib/dates"
import { type ReactNode, useRef, useState } from "react"
import type { AppData } from "./AppsSection"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 64
const MAX_VERSION_LENGTH = 64

export type AppDialogProps = {
    /** The app to rename; without it the dialog creates one. */
    app?: AppData
    isPending?: boolean
    /** The failed save request, if any. */
    error?: Error | null
    onSubmit: (name: string) => void
    onClose: () => void
    crumb?: ReactNode
    children?: ReactNode
}

export function AppDialog({ app, isPending, error, onSubmit, onClose, crumb, children }: AppDialogProps) {
    const [name, setName] = useState(app?.name ?? "")
    const nameRef = useRef<HTMLInputElement>(null)
    const errors = apiFormErrors(error, ["name"])
    const [idleLabel, busyLabel] = app ? ["Save", "Saving…"] : ["Create app", "Creating…"]

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={app ? "Rename app" : "New app"}
            crumb={crumb}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onSubmit(name.trim())}
            primary={{ label: isPending ? busyLabel : idleLabel, disabled: !name.trim() || isPending }}
            initialFocus={nameRef}
        >
            <TextField
                label="Name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                error={errors.fields.name}
                required
                ref={nameRef}
            />
            {children}
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}

export type SetVersionInput = { version: string; released_on: string }

export type SetVersionDialogProps = {
    app: AppData
    isPending?: boolean
    /** The failed save request, if any. */
    error?: Error | null
    onSubmit: (input: SetVersionInput) => void
    onClose: () => void
}

/** The later of today and the live date, so a correction always becomes the live version. */
const defaultReleasedOn = (live_released_on: string | null) => {
    const today = localToday()
    return live_released_on && live_released_on > today ? live_released_on : today
}

export function SetVersionDialog({ app, isPending, error, onSubmit, onClose }: SetVersionDialogProps) {
    const [version, setVersion] = useState("")
    const [pickedDay, setPickedDay] = useState<string>()
    const releasedOn = pickedDay ?? defaultReleasedOn(app.live_released_on)
    const versionRef = useRef<HTMLInputElement>(null)
    const errors = apiFormErrors(error, ["version", "released_on"])

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="Set live version"
            description={`Record the version of “${app.name}” that is live. To fix a wrong version, record the right one.`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => onSubmit({ version: version.trim(), released_on: releasedOn })}
            primary={{ label: isPending ? "Saving…" : "Set version", disabled: !version.trim() || isPending }}
            initialFocus={versionRef}
        >
            <TextField
                label="Version"
                value={version}
                onChange={(event) => setVersion(event.target.value)}
                maxLength={MAX_VERSION_LENGTH}
                spellCheck={false}
                error={errors.fields.version}
                required
                ref={versionRef}
            />
            <DateField
                label="Release date"
                hint="Defaults to today, or to the live date when that is later."
                value={releasedOn}
                onChange={setPickedDay}
                clearLabel="Reset to the default date"
                error={errors.fields.released_on}
            />
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}
