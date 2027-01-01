import { useRender } from "@base-ui/react/use-render"
import { ChevronLeft } from "lucide-react"
import { cloneElement, Fragment, isValidElement, memo, type ReactElement, type ReactNode } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { Skeleton } from "../ui/skeleton"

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
            {action && <div className="mt-3 flex max-w-full justify-center self-stretch">{action}</div>}
        </div>
    )
})

export type BreadcrumbItem = {
    id?: string
    label: ReactNode
    icon?: ReactNode
    render?: ReactElement
    menu?: { label: string; render: ReactElement }
}

const MAX_INLINE_CRUMBS = 4
const ROOT_CRUMBS = 2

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
            <span data-crumb-label className="truncate">
                {item.label}
            </span>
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
    const isLoading = isValidElement(item.label) && item.label.type === Skeleton
    const Tag = current && !isLoading ? "h1" : "span"
    return (
        <Tag
            aria-current={current ? "page" : undefined}
            className={cn("flex min-w-0 items-center gap-1.5", current ? "text-fg-secondary" : "text-fg-tertiary")}
        >
            {content}
        </Tag>
    )
}

function CrumbOverflow({ items, className }: { items: readonly BreadcrumbItem[]; className: string }) {
    const entries = items.flatMap((item) => {
        const menu =
            item.menu ??
            (typeof item.label === "string" && item.render ? { label: item.label, render: item.render } : undefined)
        return menu ? [{ key: item.id ?? menu.label, ...menu }] : []
    })
    return (
        <li className={cn("flex shrink-0 items-center gap-1.5", className)}>
            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label="Show hidden breadcrumbs"
                    className={cn("rounded-md px-1 text-fg-tertiary hover:text-fg-secondary", hover)}
                >
                    …
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" landmarkLabel="Breadcrumbs" className="w-auto min-w-40 max-w-80">
                    {entries.map(({ key, label, render }) => (
                        <DropdownMenuItem key={key} render={render} className="min-w-0">
                            <span title={label} className="min-w-0 truncate">
                                {label}
                            </span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <span aria-hidden className="@max-sm/panel:hidden shrink-0 text-fg-quaternary">
                ›
            </span>
        </li>
    )
}

export const Breadcrumb = memo(function Breadcrumb({ items, className }: BreadcrumbProps) {
    return (
        <nav aria-label="Breadcrumb" className={cn("min-w-0 @max-sm/panel:flex-1", className)}>
            <ol className="flex min-w-0 flex-nowrap items-center gap-1.5 @max-sm/panel:overflow-hidden">
                {items.map((item, i) => {
                    const current = i === items.length - 1
                    const back = items.length > 1 && i === items.length - 2
                    const collapsed = items.length > MAX_INLINE_CRUMBS && i >= ROOT_CRUMBS && i < items.length - 2
                    if (collapsed) return null
                    const backLink = back && items.length > 2 ? (item.menu?.render ?? item.render) : undefined
                    const backLabel = item.menu?.label ?? item.label
                    return (
                        <Fragment key={item.id ?? (typeof item.label === "string" ? item.label : i)}>
                            {back && items.length > MAX_INLINE_CRUMBS && (
                                <CrumbOverflow items={items.slice(ROOT_CRUMBS, -2)} className="@max-sm/panel:hidden" />
                            )}
                            {back && items.length > 2 && (
                                <CrumbOverflow items={items.slice(0, -1)} className="@sm/panel:hidden" />
                            )}
                            <li
                                className={cn(
                                    "flex items-center gap-1.5",
                                    !current && i < ROOT_CRUMBS ? "max-w-40 shrink-0" : "min-w-0 shrink",
                                    current &&
                                        items.length > 1 &&
                                        "@max-sm/panel:min-w-0 @max-sm/panel:grow @max-sm/panel:basis-0 @max-sm/panel:overflow-hidden",
                                    !current && !back && "@max-sm/panel:hidden",
                                    back && "@max-sm/panel:shrink @max-sm/panel:[&_[data-crumb-icon]]:hidden",
                                    back && items.length === 2 && "@max-sm/panel:min-w-16 @max-sm/panel:max-w-32",
                                )}
                            >
                                {backLink && (
                                    <>
                                        {cloneElement(
                                            backLink,
                                            {
                                                "aria-label": `Back to ${backLabel}`,
                                                className: cn(
                                                    "@sm/panel:hidden flex items-center rounded-md text-fg-tertiary hover:text-fg-secondary",
                                                    hover,
                                                ),
                                            } as object,
                                            <ChevronLeft aria-hidden className="size-4" />,
                                        )}
                                        <div className="@max-sm/panel:hidden flex min-w-0">
                                            <Crumb item={item} current={current} back={back} />
                                        </div>
                                    </>
                                )}
                                {!backLink && <Crumb item={item} current={current} back={back} />}
                                {!current && (
                                    <span
                                        aria-hidden
                                        className={cn("shrink-0 text-fg-quaternary", back && "@max-sm/panel:hidden")}
                                    >
                                        ›
                                    </span>
                                )}
                            </li>
                        </Fragment>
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

export type TitleHeaderProps = {
    title: ReactNode
    back?: ReactElement
    backLabel?: string
    menu?: ReactNode
    actions?: ReactNode
}

export const TitleHeader = memo(function TitleHeader({ title, back, backLabel, menu, actions }: TitleHeaderProps) {
    const Title = typeof title === "string" ? "h1" : "div"
    return (
        <header className="flex h-header shrink-0 items-center gap-controls-1 px-2 max-md:px-3">
            {back && (
                <Button
                    variant="ghost"
                    size="icon"
                    nativeButton={back.type === "button"}
                    render={back}
                    aria-label={backLabel ? `Back to ${backLabel}` : "Back"}
                    className="text-fg-tertiary"
                >
                    <ChevronLeft aria-hidden />
                </Button>
            )}
            <Title
                className={cn(
                    "min-w-0 truncate font-medium text-fg-primary text-heading max-md:font-semibold",
                    !back && "pl-2 max-md:pl-1",
                )}
            >
                {title}
            </Title>
            {(menu || actions) && (
                <div className="ml-auto flex shrink-0 items-center gap-controls-0">
                    {menu}
                    {actions}
                </div>
            )}
        </header>
    )
})

export type ToolbarProps = {
    left?: ReactNode
    /** Left of `right` on desktop; on phones a full-width row under the tabs. */
    search?: ReactNode
    right?: ReactNode
}

export const Toolbar = memo(function Toolbar({ left, search, right }: ToolbarProps) {
    return (
        <div className="flex h-toolbar shrink-0 items-center gap-2 px-4 max-md:h-auto max-md:min-h-toolbar max-md:flex-wrap max-md:py-1">
            {left}
            {search && <div className="ml-auto max-md:order-last max-md:basis-full md:-mr-1.5">{search}</div>}
            {right && (
                <div className={cn("ml-auto flex items-center gap-controls-0.5", search && "md:ml-0")}>{right}</div>
            )}
        </div>
    )
})
