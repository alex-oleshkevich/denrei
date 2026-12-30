import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DateField } from "@denrei/kit/components/app/date-field"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { FieldError } from "@denrei/kit/components/ui/field"
import { ApiError } from "@denrei/kit/lib/api-error"
import { type ReactNode, type RefObject, useRef, useState } from "react"
import { MAX_VERSION_LENGTH, ReleaseAppsField } from "./ReleaseAppsField"
import { type IssueRefData, type ReleaseData, releaseLabel, UnfinishedIssues } from "./release-parts"
import type { ReleaseAppVersion } from "./releases-data"

const DIALOG_WIDTH_PX = 480
const MAX_NAME_LENGTH = 255

const CONFLICT = 409

/** The server refuses a taken version with a plain conflict that names no field. */
export function releaseFormErrors(error: unknown, fieldNames: readonly string[]): ReturnType<typeof apiFormErrors> {
    if (error instanceof ApiError && error.status === CONFLICT) return { fields: { version: error.message } }
    return apiFormErrors(error, fieldNames)
}

type SaveState = {
    isPending?: boolean
    error?: Error | null
    onClose: () => void
}

type SaveDialogProps = SaveState & {
    title: string
    isIncomplete?: boolean
    initialFocus?: RefObject<HTMLElement | null>
    onSubmit: () => void
    children: ReactNode
    fields: readonly string[]
}

function SaveDialog({ title, isIncomplete, isPending, error, fields, onClose, children, ...props }: SaveDialogProps) {
    const { form } = releaseFormErrors(error, fields)
    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={title}
            width={DIALOG_WIDTH_PX}
            primary={{ label: isPending ? "Saving…" : "Save", disabled: isIncomplete || isPending }}
            {...props}
        >
            {children}
            {form && <FieldError className="text-meta">{form}</FieldError>}
        </DialogShell>
    )
}

export type ChangeVersionDialogProps = SaveState & {
    release: Pick<ReleaseData, "version" | "name">
    onSubmit: (version: string) => void
}

export function ChangeVersionDialog({ release, onSubmit, ...state }: ChangeVersionDialogProps) {
    const [version, setVersion] = useState(release.version)
    const versionRef = useRef<HTMLInputElement>(null)

    return (
        <SaveDialog
            {...state}
            title={`Change version of ${releaseLabel(release)}`}
            isIncomplete={!version.trim()}
            fields={["version"]}
            initialFocus={versionRef}
            onSubmit={() => onSubmit(version.trim())}
        >
            <TextField
                label="Version"
                value={version}
                onChange={(event) => setVersion(event.target.value)}
                maxLength={MAX_VERSION_LENGTH}
                spellCheck={false}
                autoComplete="off"
                error={releaseFormErrors(state.error, ["version"]).fields.version}
                required
                ref={versionRef}
            />
        </SaveDialog>
    )
}

export type RenameReleaseDialogProps = SaveState & {
    release: Pick<ReleaseData, "version" | "name">
    onSubmit: (name: string | null) => void
}

export function RenameReleaseDialog({ release, onSubmit, ...state }: RenameReleaseDialogProps) {
    const [name, setName] = useState(release.name ?? "")
    const nameRef = useRef<HTMLInputElement>(null)

    return (
        <SaveDialog
            {...state}
            title={`Rename ${releaseLabel(release)}`}
            fields={["name"]}
            initialFocus={nameRef}
            onSubmit={() => onSubmit(name.trim() || null)}
        >
            <TextField
                label="Name"
                hint="Leave it empty to show the version alone."
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                error={releaseFormErrors(state.error, ["name"]).fields.name}
                ref={nameRef}
            />
        </SaveDialog>
    )
}

export type TargetDateDialogProps = SaveState & {
    release: Pick<ReleaseData, "version" | "name" | "target_date">
    onSubmit: (target_date: string | null) => void
}

export function TargetDateDialog({ release, onSubmit, ...state }: TargetDateDialogProps) {
    const [targetDate, setTargetDate] = useState(release.target_date ?? undefined)
    const dateRef = useRef<HTMLButtonElement>(null)

    return (
        <SaveDialog
            {...state}
            title={`Target date of ${releaseLabel(release)}`}
            fields={["target_date"]}
            initialFocus={dateRef}
            onSubmit={() => onSubmit(targetDate ?? null)}
        >
            <DateField
                ref={dateRef}
                label="Target date"
                value={targetDate}
                onChange={setTargetDate}
                clearLabel="Remove target date"
                error={releaseFormErrors(state.error, ["target_date"]).fields.target_date}
            />
        </SaveDialog>
    )
}

export type ChangeAppsDialogProps = SaveState & {
    release: Pick<ReleaseData, "version" | "name"> & { apps: readonly ReleaseAppVersion[] }
    apps: readonly { app_id: string; name: string }[]
    onSubmit: (apps: ReleaseAppVersion[]) => void
}

export function ChangeAppsDialog({ release, apps, onSubmit, ...state }: ChangeAppsDialogProps) {
    const [edits, setEdits] = useState<ReadonlyMap<string, string | undefined>>(new Map())
    const versions = new Map<string, string | undefined>([
        ...release.apps.map((app) => [app.app_id, app.version] as const),
        ...edits,
    ])
    const firstAppRef = useRef<HTMLElement>(null)
    const change = (app_id: string, version: string | undefined) => setEdits(new Map(edits).set(app_id, version))

    return (
        <SaveDialog
            {...state}
            title={`Apps in ${releaseLabel(release)}`}
            fields={["apps"]}
            initialFocus={apps.length > 0 ? firstAppRef : undefined}
            onSubmit={() =>
                onSubmit(
                    [...versions].flatMap(([app_id, version]) =>
                        version === undefined ? [] : [{ app_id, version: version.trim() || release.version }],
                    ),
                )
            }
        >
            {apps.length === 0 ? (
                <p className="text-fg-tertiary text-ui">This project has no apps. Add them in Project settings.</p>
            ) : (
                <ReleaseAppsField
                    firstRef={firstAppRef}
                    apps={apps.map((app) => ({
                        ...app,
                        isIncluded: versions.get(app.app_id) !== undefined,
                        version: versions.get(app.app_id) ?? "",
                    }))}
                    error={releaseFormErrors(state.error, ["apps"]).fields.apps}
                    onIncludedChange={(app_id, isIncluded) => change(app_id, isIncluded ? release.version : undefined)}
                    onVersionChange={change}
                />
            )}
        </SaveDialog>
    )
}

export type LiveDeliveryDialogProps = {
    release: Pick<ReleaseData, "version" | "name">
    appName: string
    unfinished: readonly IssueRefData[]
    /** The next planned release; null when there is none to move to. */
    nextReleaseLabel: string | null
    isChecking?: boolean
    error?: Error | null
    onOpenChange: (open: boolean) => void
    onConfirm: () => void
}

export function LiveDeliveryDialog({
    release,
    appName,
    unfinished,
    nextReleaseLabel,
    isChecking,
    error,
    onOpenChange,
    onConfirm,
}: LiveDeliveryDialogProps) {
    const releaseRef = useRef<HTMLButtonElement>(null)
    const label = releaseLabel(release)

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title={`Release ${label}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => !isChecking && onConfirm()}
            primary={{ label: "Release", ref: releaseRef }}
            compact
            initialFocus={releaseRef}
        >
            <p className="wrap-anywhere">
                {appName} is the last app to go live, so this releases {label}.
            </p>
            {isChecking && (
                <p role="status" className="text-fg-tertiary text-meta">
                    Checking issues…
                </p>
            )}
            {unfinished.length > 0 && (
                <Field group label="Unfinished issues">
                    <UnfinishedIssues issues={unfinished} />
                    <p className="wrap-anywhere text-fg-tertiary text-ui">
                        {nextReleaseLabel
                            ? `They move to ${nextReleaseLabel}.`
                            : `They stay in ${label}, because no other release is planned.`}
                    </p>
                </Field>
            )}
            {error && <FieldError className="text-meta">{error.message}</FieldError>}
        </DialogShell>
    )
}
