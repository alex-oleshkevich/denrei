import { useRender } from "@base-ui/react/use-render"
import { ChevronLeft } from "lucide-react"
import { memo, type ReactElement, type ReactNode } from "react"
import { cn } from "../../lib/utils"

const hover = "transition-colors duration-150 hover:duration-0"

type EmptyStateProps = { icon: ReactNode; title: ReactNode; description?: ReactNode; action?: ReactNode }

export const EmptyState = memo(function EmptyState({ icon, title, description, action }: EmptyStateProps) {
    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 py-16 text-center">
            <span aria-hidden className="mb-2 text-fg-quaternary [&_svg]:size-8">
                {icon}
            </span>
            <p className="font-medium text-fg-primary text-heading">{title}</p>
            {description && <p className="max-w-[44ch] text-fg-tertiary text-ui">{description}</p>}
            {action && <div className="mt-3">{action}</div>}
        </div>
    )
})

export type BreadcrumbItem = {
    id?: string
    label: ReactNode
    icon?: ReactNode
    render?: ReactElement
}

export type BreadcrumbProps = { items: readonly BreadcrumbItem[]; className?: string }

function Crumb({ item, current, back }: { item: BreadcrumbItem; current: boolean; back?: boolean }) {
    const content = (
        <>
            {back && <ChevronLeft aria-hidden className="@max-sm/panel:block hidden size-4 shrink-0" />}
            {item.icon && (
                <span data-crumb-icon className="flex shrink-0 items-center">
                    {item.icon}
                </span>
            )}
            <span className="truncate">{item.label}</span>
        </>
    )
    const link = useRender({
        defaultTagName: "a",
        render: item.render,
        enabled: !current && Boolean(item.render),
        props: {
            className: cn(
                "flex min-w-0 items-center gap-1.5 rounded-md text-fg-tertiary hover:text-fg-secondary",
                hover,
            ),
            children: content,
        },
    })
    if (link) return link
    return (
        <span
            aria-current={current ? "page" : undefined}
            className={cn("flex min-w-0 items-center gap-1.5", current ? "text-fg-secondary" : "text-fg-tertiary")}
        >
            {content}
        </span>
    )
}

export const Breadcrumb = memo(function Breadcrumb({ items, className }: BreadcrumbProps) {
    return (
        <nav aria-label="Breadcrumb" className={cn("min-w-0 @max-sm/panel:flex-1", className)}>
            <ol className="flex @max-sm/panel:h-9 min-w-0 @max-sm/panel:flex-wrap items-center gap-1.5 @max-sm/panel:gap-y-10 @max-sm/panel:overflow-hidden">
                {items.map((item, i) => {
                    const current = i === items.length - 1
                    const back = items.length > 1 && i === items.length - 2
                    return (
                        <li
                            key={item.id ?? (typeof item.label === "string" ? item.label : i)}
                            className={cn(
                                "flex items-center gap-1.5",
                                current ? "min-w-0 shrink" : cn("shrink-[100000]", item.icon ? "min-w-8.5" : "min-w-3"),
                                current && items.length > 1 && "@max-sm/panel:grow @max-sm/panel:basis-12",
                                !current && !back && "@max-sm/panel:hidden",
                                back &&
                                    "@max-sm/panel:min-w-0 @max-sm/panel:max-w-[25%] @max-sm/panel:shrink-0 @max-sm/panel:[&_[data-crumb-icon]]:hidden",
                            )}
                        >
                            <Crumb item={item} current={current} back={back} />
                            {!current && (
                                <span
                                    aria-hidden
                                    className={cn("shrink-0 text-fg-quaternary", back && "@max-sm/panel:hidden")}
                                >
                                    ›
                                </span>
                            )}
                        </li>
                    )
                })}
            </ol>
        </nav>
    )
})

type ViewHeaderProps = { title: ReactNode; actions?: ReactNode }

export const ViewHeader = memo(function ViewHeader({ title, actions }: ViewHeaderProps) {
    return (
        <header className="flex h-header shrink-0 items-center gap-2 px-4">
            <div className="flex min-w-0 @max-sm/panel:flex-1 items-center gap-1.5 font-medium text-fg-secondary text-ui">
                {title}
            </div>
            {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
    )
})

export type ToolbarProps = { left?: ReactNode; right?: ReactNode }

export const Toolbar = memo(function Toolbar({ left, right }: ToolbarProps) {
    return (
        <div className="flex h-toolbar shrink-0 items-center gap-2 px-4">
            {left}
            {right && <div className="ml-auto flex items-center gap-0.5">{right}</div>}
        </div>
    )
})
