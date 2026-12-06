// Settings page layout (ported from the prototype): titled groups, cards, table-like rows. Props in, JSX out.

import type { ComponentProps, ReactNode } from "react"
import { cn } from "../../../lib/utils"

type SettingsTitleProps = { title: ReactNode; description?: ReactNode }

export function SettingsTitle({ title, description }: SettingsTitleProps) {
    return (
        <header className="mb-6 flex items-end gap-4 px-4">
            <div className="flex min-w-0 flex-col gap-1">
                <h1 className="font-medium text-fg-primary text-title">{title}</h1>
                {description && <p className="text-fg-tertiary text-ui">{description}</p>}
            </div>
        </header>
    )
}

type SettingsGroupProps = {
    title?: ReactNode
    description?: ReactNode
    actions?: ReactNode
    children: ReactNode
}

/** Titled group: heading and muted description, then its content (usually a SettingsBox). */
export function SettingsGroup({ title, description, actions, children }: SettingsGroupProps) {
    return (
        <section className="mt-8 flex flex-col first:mt-0">
            {(title || description || actions) && (
                <div className="mb-2 flex items-end gap-3 px-4">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        {title && <h2 className="font-medium text-fg-primary text-heading">{title}</h2>}
                        {description && <p className="text-fg-tertiary text-ui">{description}</p>}
                    </div>
                    {actions && <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>}
                </div>
            )}
            {children}
        </section>
    )
}

/** Card holding SettingsRows, with hairlines between them. */
export function SettingsBox({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="settings-card"
            className={cn(
                "@container/card flex flex-col overflow-hidden rounded-card bg-settings-card shadow-settings-card [&>*+*]:border-settings-line [&>*+*]:border-t",
                className,
            )}
            {...props}
        />
    )
}

type SettingsRowProps = {
    title: ReactNode
    description?: ReactNode
    /** Right side: a button, or fixed-width columns when `columns` is set. */
    control?: ReactNode
    icon?: ReactNode
    /** Table-like row: `control` holds fixed-width columns and never stacks under the label. */
    columns?: boolean
}

/** Row of a settings box: title and description left, control right. */
export function SettingsRow({ title, description, control, icon, columns }: SettingsRowProps) {
    return (
        <div
            className={cn(
                "flex min-h-14 items-center gap-3 p-4",
                // Narrow cards put the label above the control.
                control && !columns && "@max-md/card:flex-col @max-md/card:items-stretch @max-md/card:gap-1.5",
            )}
        >
            {icon && (
                <span className="flex shrink-0 items-center text-fg-tertiary [&_svg:not([class*='size-'])]:size-4">
                    {icon}
                </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className="font-medium text-fg-primary text-ui">{title}</span>
                {description && <span className="text-fg-tertiary text-ui">{description}</span>}
            </span>
            {control && (
                <span
                    className={cn(
                        "flex shrink-0 items-center",
                        columns
                            ? "gap-3 @max-md/card:gap-1"
                            : "@max-md/card:w-full @max-md/card:shrink @max-md/card:flex-wrap gap-1.5",
                    )}
                >
                    {control}
                </span>
            )}
        </div>
    )
}

type SettingsTableHeaderProps = { label?: ReactNode; children: ReactNode }

/** Column captions above table-like SettingsRows: label left, fixed-width captions right. */
export function SettingsTableHeader({ label, children }: SettingsTableHeaderProps) {
    return (
        <div className="flex h-band items-center gap-3 border-settings-line border-b px-4 text-fg-tertiary text-meta @max-md/card:hidden">
            <span className="flex-1">{label}</span>
            <span className="flex shrink-0 items-center gap-3">{children}</span>
        </div>
    )
}
