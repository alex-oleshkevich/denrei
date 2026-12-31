import { Checkbox, Field, inputClass } from "@denrei/kit/components/app/settings/controls"
import { cn } from "@denrei/kit/lib/utils"
import type { Ref } from "react"

export const MAX_VERSION_LENGTH = 64

export type ReleaseAppChoice = { app_id: string; name: string; isIncluded: boolean; version: string }

export type ReleaseAppsFieldProps = {
    apps: readonly ReleaseAppChoice[]
    error?: string
    firstRef?: Ref<HTMLElement>
    onIncludedChange: (app_id: string, isIncluded: boolean) => void
    onVersionChange: (app_id: string, version: string) => void
}

export function ReleaseAppsField({ apps, error, firstRef, onIncludedChange, onVersionChange }: ReleaseAppsFieldProps) {
    return (
        <Field label="Apps" group>
            <ul className="flex flex-col gap-1">
                {apps.map((app, index) => (
                    <li key={app.app_id} className="flex min-h-control items-center gap-3">
                        {/* biome-ignore lint/a11y/noLabelWithoutControl: Base UI renders the control inside the label */}
                        <label className="press-row flex min-w-0 flex-1 items-center gap-2 py-1 text-fg-primary text-ui">
                            <Checkbox
                                ref={index === 0 ? firstRef : undefined}
                                label={app.name}
                                checked={app.isIncluded}
                                onChange={(isIncluded) => onIncludedChange(app.app_id, isIncluded)}
                            />
                            <span className="wrap-anywhere min-w-0">{app.name}</span>
                        </label>
                        {app.isIncluded && (
                            <input
                                value={app.version}
                                aria-label={`Version of ${app.name}`}
                                maxLength={MAX_VERSION_LENGTH}
                                spellCheck={false}
                                onChange={(event) => onVersionChange(app.app_id, event.target.value)}
                                className={cn(inputClass, "tabular w-40 shrink-0")}
                            />
                        )}
                    </li>
                ))}
            </ul>
            {error && <span className="text-error text-meta">{error}</span>}
        </Field>
    )
}
