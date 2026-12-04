import type { ReactNode } from "react"

type SettingsTitleProps = { title: ReactNode; description?: ReactNode }

/** Settings page header: large title and an optional intro line; text aligns with row content. */
export function SettingsTitle({ title, description }: SettingsTitleProps) {
    return (
        <header className="mb-6 flex items-end gap-4 px-4">
            <div className="flex min-w-0 flex-col gap-1">
                <h1 className="flex items-center gap-2.5 font-medium text-fg-primary text-title">{title}</h1>
                {description && <p className="text-fg-tertiary text-ui">{description}</p>}
            </div>
        </header>
    )
}
