import { submitApiForm, useApiForm } from "@denrei/kit/components/app/form"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { toast } from "@denrei/kit/components/ui/toast"
import { nextCalverVersion } from "./calver"
import type { ProjectChange, VersionScheme } from "./projects-data"

const MAX_FORMAT_LENGTH = 64

const SCHEME_OPTIONS: { value: VersionScheme; label: string }[] = [
    { value: "none", label: "None" },
    { value: "semver", label: "SemVer" },
    { value: "calver", label: "CalVer" },
]

const SCHEME_DESCRIPTION: Record<VersionScheme, string> = {
    none: "No version is suggested for a new release.",
    semver: "A new release gets the next patch or minor version, such as 3.3.0.",
    calver: "A new release gets the next version from its date.",
}

const CALVER_TOKENS = [
    ["YYYY", "Year"],
    ["YY", "Year, two digits"],
    ["MM", "Month"],
    ["DD", "Day"],
    ["WW", "ISO week"],
    ["PATCH", "Counter for the same date"],
] as const

export type VersionSchemeSettingsProps = {
    scheme: VersionScheme
    calverFormat: string
    /** Versions of the releases that are not canceled, so the preview counts past them. */
    versions: readonly string[]
    onSave: (change: ProjectChange) => Promise<unknown>
}

export function VersionSchemeSettings({ scheme, calverFormat, versions, onSave }: VersionSchemeSettingsProps) {
    const changeScheme = (version_scheme: VersionScheme) =>
        void onSave({ version_scheme }).catch((error) =>
            toast.add({ title: error instanceof Error ? error.message : "Something went wrong", type: "error" }),
        )

    return (
        <SettingsGroup title="Versions">
            <SettingsBox>
                <SettingsRow
                    title="Version scheme"
                    description={SCHEME_DESCRIPTION[scheme]}
                    control={
                        <OptionSelect
                            label="Version scheme"
                            value={scheme}
                            options={SCHEME_OPTIONS}
                            onChange={changeScheme}
                        />
                    }
                />
                {scheme === "calver" && (
                    <CalverFormat key={calverFormat} format={calverFormat} versions={versions} onSave={onSave} />
                )}
            </SettingsBox>
        </SettingsGroup>
    )
}

type CalverFormatProps = Pick<VersionSchemeSettingsProps, "versions" | "onSave"> & { format: string }

function CalverFormat({ format, versions, onSave }: CalverFormatProps) {
    const form = useApiForm<{ calver_format: string }>({
        defaultValues: { calver_format: format },
        submit: ({ calver_format }) => onSave({ calver_format }),
    })

    return (
        <div className="px-4 py-4">
            <form.AppForm>
                <form
                    noValidate
                    className="flex flex-col gap-3"
                    onSubmit={(event) => {
                        event.preventDefault()
                        submitApiForm(form)
                    }}
                >
                    <form.AppField name="calver_format">
                        {(field) => {
                            const next = nextCalverVersion(field.state.value, new Date(), versions)
                            const hasError = field.state.meta.errors.length > 0
                            return (
                                <>
                                    <field.TextField label="Format" maxLength={MAX_FORMAT_LENGTH} spellCheck={false} />
                                    <p aria-live="polite" className="wrap-anywhere text-fg-secondary text-ui">
                                        {next && (
                                            <>
                                                Next version: <span className="tabular font-medium">{next}</span>
                                            </>
                                        )}
                                        {!next && !hasError && "A format needs a date token and PATCH."}
                                    </p>
                                </>
                            )
                        }}
                    </form.AppField>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-meta">
                        {CALVER_TOKENS.map(([token, meaning]) => (
                            <div key={token} className="contents">
                                <dt className="font-mono text-fg-secondary">{token}</dt>
                                <dd className="text-fg-tertiary">{meaning}</dd>
                            </div>
                        ))}
                    </dl>
                    <form.SubmitButton>Save format</form.SubmitButton>
                </form>
            </form.AppForm>
        </div>
    )
}
