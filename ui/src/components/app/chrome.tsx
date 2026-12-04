import { memo, type ReactNode } from "react"

type EmptyStateProps = { icon: ReactNode; title: ReactNode; description?: ReactNode }

/** Centered calm empty state. */
export const EmptyState = memo(function EmptyState({ icon, title, description }: EmptyStateProps) {
    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-16 text-center">
            <span aria-hidden className="mb-2 text-fg-quaternary [&_svg]:size-8">
                {icon}
            </span>
            <p className="font-medium text-fg-primary text-heading">{title}</p>
            {description && <p className="max-w-[44ch] text-fg-tertiary text-ui">{description}</p>}
        </div>
    )
})

type ViewHeaderProps = { title: ReactNode }

/** Top bar of a view: the title left. */
export const ViewHeader = memo(function ViewHeader({ title }: ViewHeaderProps) {
    return (
        <header className="flex h-header shrink-0 items-center gap-2 px-4">
            <div className="flex min-w-0 items-center gap-1.5 font-medium text-fg-secondary text-ui">{title}</div>
        </header>
    )
})
