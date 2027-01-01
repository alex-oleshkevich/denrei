import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { DatePicker } from "@denrei/kit/components/app/pickers"
import { Chip } from "@denrei/kit/components/app/pills"
import { FieldError } from "@denrei/kit/components/ui/field"
import { formatShortDay } from "@denrei/kit/lib/dates"
import { CalendarDays, Check } from "lucide-react"
import { useRef, useState } from "react"
import { type ProjectData, ProjectPicker } from "@/features/projects"
import { MAX_VERSION_LENGTH, ReleaseAppsField } from "./ReleaseAppsField"
import { releaseFormErrors } from "./release-dialogs"
import type { ReleaseInput, VersionBump, VersionSuggestion } from "./releases-data"

const DIALOG_WIDTH_PX = 560
const MAX_NAME_LENGTH = 255

const BUMPS: readonly { value: VersionBump; label: string }[] = [
    { value: "patch", label: "Patch" },
    { value: "minor", label: "Minor" },
    { value: "major", label: "Major" },
]

export type NewReleaseDialogProps = {
    projects: readonly ProjectData[]
    projectId: string
    onProjectChange: (project_id: string) => void
    apps: readonly { app_id: string; name: string }[]
    suggestion?: VersionSuggestion
    /** A newer suggestion is on its way, so the shown one must not be saved. */
    isSuggesting?: boolean
    bump?: VersionBump
    onBumpChange: (bump: VersionBump) => void
    targetDate?: string
    onTargetDateChange: (day: string | undefined) => void
    isPending?: boolean
    error?: Error | null
    onSubmit: (input: ReleaseInput) => void
    onClose: () => void
}

export function NewReleaseDialog({
    projects,
    projectId,
    onProjectChange,
    apps,
    suggestion,
    isSuggesting,
    bump,
    onBumpChange,
    targetDate,
    onTargetDateChange,
    isPending,
    error,
    onSubmit,
    onClose,
}: NewReleaseDialogProps) {
    const [typedVersion, setTypedVersion] = useState<string>()
    const [name, setName] = useState("")
    const [included, setIncluded] = useState<ReadonlySet<string>>(new Set<string>())
    const [typedAppVersions, setTypedAppVersions] = useState<Record<string, string>>({})
    const versionRef = useRef<HTMLInputElement>(null)

    const project = projects.find((candidate) => candidate.project_id === projectId)
    const isSemver = project?.version_scheme === "semver"
    const version = typedVersion ?? suggestion?.version ?? ""
    const appVersion = (app_id: string) =>
        typedAppVersions[app_id] ??
        (isSemver ? suggestion?.apps.find((app) => app.app_id === app_id)?.version : undefined) ??
        version
    const errors = releaseFormErrors(error, ["version", "name", "target_date", "apps"])
    const isWaiting = isSuggesting && typedVersion === undefined

    const pickBump = (next: VersionBump) => {
        setTypedVersion(undefined)
        setTypedAppVersions({})
        onBumpChange(next)
    }

    const submit = () =>
        onSubmit({
            version: version.trim(),
            name: name.trim() || null,
            target_date: targetDate ?? null,
            apps: apps
                .filter((app) => included.has(app.app_id))
                .map(({ app_id }) => ({ app_id, version: appVersion(app_id).trim() || undefined })),
        })

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            crumb={project?.name}
            title="New release"
            width={DIALOG_WIDTH_PX}
            onSubmit={submit}
            primary={{
                label: isPending ? "Creating…" : "Create release",
                disabled: !version.trim() || isWaiting || isPending,
            }}
            initialFocus={versionRef}
        >
            <div className="flex flex-col gap-2">
                <TextField
                    label="Version"
                    value={version}
                    onChange={(event) => setTypedVersion(event.target.value)}
                    maxLength={MAX_VERSION_LENGTH}
                    spellCheck={false}
                    autoComplete="off"
                    error={errors.fields.version}
                    required
                    ref={versionRef}
                />
                {isSemver && (
                    <fieldset aria-label="Version bump" className="flex flex-wrap items-center gap-controls-1.5">
                        {BUMPS.map(({ value, label }) => (
                            <Chip
                                key={value}
                                label={label}
                                icon={bump === value ? <Check /> : undefined}
                                aria-pressed={bump === value}
                                className="aria-pressed:bg-band aria-pressed:text-fg-primary"
                                onClick={() => pickBump(value)}
                            />
                        ))}
                    </fieldset>
                )}
            </div>
            <TextField
                label="Name"
                placeholder="Optional"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                error={errors.fields.name}
            />
            <div className="flex flex-wrap items-center gap-controls-1.5">
                <ProjectPicker projects={projects} value={projectId} onChange={onProjectChange}>
                    <Chip
                        icon={project && <InitialMark name={project.name} hue={project.hue} />}
                        label={project?.name ?? "Project"}
                    />
                </ProjectPicker>
                <DatePicker value={targetDate} onChange={onTargetDateChange} clearLabel="Remove target date">
                    <Chip
                        icon={<CalendarDays />}
                        label={targetDate ? `Target ${formatShortDay(targetDate)}` : "Target date"}
                    />
                </DatePicker>
            </div>
            {errors.fields.target_date && <FieldError>{errors.fields.target_date}</FieldError>}
            {apps.length > 0 && (
                <ReleaseAppsField
                    apps={apps.map((app) => ({
                        ...app,
                        isIncluded: included.has(app.app_id),
                        version: appVersion(app.app_id),
                    }))}
                    error={errors.fields.apps}
                    onIncludedChange={(app_id, isIncluded) => {
                        const next = new Set(included)
                        if (isIncluded) next.add(app_id)
                        else next.delete(app_id)
                        setIncluded(next)
                    }}
                    onVersionChange={(app_id, value) => setTypedAppVersions({ ...typedAppVersions, [app_id]: value })}
                />
            )}
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}
