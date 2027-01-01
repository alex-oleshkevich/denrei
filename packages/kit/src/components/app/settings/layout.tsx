// Settings page layout (ported from the prototype): titled groups, cards, table-like rows. Props in, JSX out.

import { useRender } from "@base-ui/react/use-render"
import { ChevronRight } from "lucide-react"
import type { ComponentProps, ReactElement, ReactNode } from "react"
import { cn } from "../../../lib/utils"

type SettingsTitleProps = { title: ReactNode; description?: ReactNode; actions?: ReactNode }

export function SettingsTitle({ title, description, actions }: SettingsTitleProps) {
    return (
        <header data-slot="settings-title" className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3 px-4 max-md:px-0">
            <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
                <h1 className="wrap-anywhere text-fg-primary text-title">{title}</h1>
                {description && <p className="wrap-anywhere text-fg-tertiary text-ui">{description}</p>}
            </div>
            {actions && (
                <div className="ml-auto flex flex-wrap items-center justify-end gap-controls-1.5">{actions}</div>
            )}
        </header>
    )
}

type SettingsGroupProps = {
    title?: ReactNode
    description?: ReactNode
    actions?: ReactNode
    children: ReactNode
}

type SettingsToolbarProps = {
    search?: ReactNode
    /** Filter or sort control: right of the search field, in line with it on phones. */
    tools?: ReactNode
    /** Primary action last: on phones the actions stack full width, the primary first. */
    actions?: ReactNode
    className?: string
}

/** Search, tools and actions above a settings list. */
export function SettingsToolbar({ search, tools, actions, className }: SettingsToolbarProps) {
    return (
        <div
            data-slot="settings-toolbar"
            className={cn(
                "mb-6 flex flex-wrap items-center gap-2 max-md:mb-4 md:[&>label]:w-[28ch] max-md:[&>label]:w-auto max-md:[&>label]:flex-1",
                className,
            )}
        >
            {search}
            {tools}
            {actions && (
                <div className="ml-auto flex items-center gap-2 max-md:w-full max-md:flex-col-reverse max-md:items-stretch">
                    {actions}
                </div>
            )}
        </div>
    )
}

/** Titled group: heading and muted description, then its content (usually a SettingsBox). */
export function SettingsGroup({ title, description, actions, children }: SettingsGroupProps) {
    return (
        <section className="mt-8 flex flex-col first:mt-0">
            {(title || description || actions) && (
                <div className={cn("mb-2 flex flex-wrap items-end gap-3 px-4 max-md:px-0", actions && "max-md:mb-4")}>
                    <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
                        {title && <h2 className="wrap-anywhere font-medium text-fg-primary text-heading">{title}</h2>}
                        {description && <p className="wrap-anywhere text-fg-tertiary text-ui">{description}</p>}
                    </div>
                    {actions && (
                        <div className="ml-auto flex shrink-0 items-center gap-controls-1.5 max-md:w-full max-md:[&_[data-slot=button]]:flex-1">
                            {actions}
                        </div>
                    )}
                </div>
            )}
            {children}
        </section>
    )
}

/** Card holding SettingsRows, with hairlines between them. On phones it runs through the page's --settings-gutter to the edges. */
export function SettingsBox({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="settings-card"
            className={cn(
                "@container/card flex flex-col overflow-hidden rounded-card bg-settings-card shadow-settings-card max-md:mx-[calc(var(--settings-gutter,0px)*-1)] max-md:rounded-none [&>:where(:not(:first-child))]:border-settings-line [&>:where(:not(:first-child))]:border-t",
                className,
            )}
            {...props}
        />
    )
}

type SettingsRowProps = Omit<ComponentProps<"div">, "title" | "children"> & {
    title: ReactNode
    description?: ReactNode
    /** Status or date: right of the text; on phones on its own line under the title. */
    meta?: ReactNode
    /** Right side: a button, or fixed-width columns when `columns` is set. */
    control?: ReactNode
    icon?: ReactNode
    /** The "···" menu: always the row's right edge, centered vertically, even when `control` wraps under the text. */
    menu?: ReactNode
    /** Table-like row: `control` holds fixed-width columns and never stacks under the label. */
    columns?: boolean
    /** Makes the whole row this link or button, with a chevron. */
    render?: ReactElement
}

/** Row of a settings box: title and description left, control right. */
export function SettingsRow({
    title,
    description,
    meta,
    control,
    menu,
    icon,
    columns,
    render,
    className,
    ...props
}: SettingsRowProps) {
    const content = (
        <>
            {icon && (
                <span className="flex shrink-0 items-center text-fg-tertiary [&_svg:not([class*='size-'])]:size-4">
                    {icon}
                </span>
            )}
            <span
                className={cn(
                    "contents",
                    !columns &&
                        "@max-md/card:flex @max-md/card:min-w-0 @max-md/card:flex-1 @max-md/card:flex-wrap @max-md/card:items-center @max-md/card:gap-x-3 @max-md/card:gap-y-1.5",
                )}
            >
                <span
                    className={cn(
                        "min-w-0 flex-1 text-left",
                        meta
                            ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 max-md:grid-cols-1 max-md:gap-y-1.5"
                            : "flex flex-col",
                        control && !columns && "@max-md/card:basis-48",
                    )}
                >
                    <span className="wrap-anywhere font-medium text-fg-primary text-ui max-md:text-row">{title}</span>
                    {meta && (
                        <span className="flex min-w-0 items-center md:col-start-2 md:row-span-2 md:row-start-1">
                            {meta}
                        </span>
                    )}
                    {description && <span className="wrap-anywhere text-fg-tertiary text-ui">{description}</span>}
                </span>
                {control && (
                    <span
                        className={cn(
                            "flex shrink-0 items-center",
                            columns
                                ? "gap-3 @max-md/card:gap-controls-1"
                                : "@max-md/card:ml-auto @max-md/card:max-w-full @max-md/card:shrink @max-md/card:flex-wrap gap-controls-1.5",
                        )}
                    >
                        {control}
                    </span>
                )}
            </span>
            {menu && (
                <span className={cn("flex shrink-0 items-center self-center", meta && !columns && "md:-ml-1.5")}>
                    {menu}
                </span>
            )}
            {render && <ChevronRight aria-hidden className="size-4 shrink-0 text-fg-tertiary" />}
        </>
    )
    return useRender({
        render: render ?? <div />,
        props: {
            ...props,
            className: cn(
                "press-row flex min-h-14 items-center gap-3 p-4",
                render &&
                    "w-full text-left outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:bg-band focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset",
                className,
            ),
            children: content,
        },
    })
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
