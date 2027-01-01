import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { ChevronRight } from "lucide-react"
import {
    type ComponentProps,
    type CSSProperties,
    type MouseEvent,
    memo,
    type ReactElement,
    type ReactNode,
} from "react"
import { cn } from "../../lib/utils"

const MAX_CACHED_POSITIONS = 1024
const itemStyles = new Map<number, CSSProperties>()

/** The style of a virtual list item at `top`, cached so a memoized row keeps its props on scroll. */
export function positionStyle(top: number): CSSProperties {
    let style = itemStyles.get(top)
    if (!style) {
        if (itemStyles.size >= MAX_CACHED_POSITIONS) itemStyles.clear()
        style = { position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${top}px)` }
        itemStyles.set(top, style)
    }
    return style
}

export type GroupBandProps = Omit<ComponentProps<"div">, "children"> & {
    icon?: ReactNode
    label: ReactNode
    actions?: ReactNode
    actionsVisible?: boolean
    onToggle?: () => void
    onToggleAll?: (collapse: boolean) => void
    collapsed?: boolean
}

export const GroupBand = memo(function GroupBand({
    icon,
    label,
    actions,
    actionsVisible,
    onToggle,
    onToggleAll,
    collapsed,
    className,
    ...props
}: GroupBandProps) {
    const heading = (
        <>
            {icon}
            <span className="truncate font-semibold text-fg-primary">{label}</span>
        </>
    )
    const toggle = (event: MouseEvent) => {
        if (event.altKey && onToggleAll) onToggleAll(!collapsed)
        else onToggle?.()
    }
    return (
        <div
            className={cn(
                "group sticky top-0 z-10 flex h-band items-center gap-2 bg-band text-ui max-md:h-touch",
                onToggle ? "pr-4 pl-1.5" : "px-4",
                className,
            )}
            {...props}
        >
            {onToggle ? (
                <button
                    type="button"
                    aria-expanded={!collapsed}
                    title={onToggleAll ? `${collapsed ? "Expand" : "Collapse"} · Alt-click for all groups` : undefined}
                    onClick={toggle}
                    className="press-row -my-1 flex min-w-0 items-center gap-2 rounded-md py-1 pr-1.5 pl-1 hover:bg-hover max-md:my-0 max-md:flex-1 max-md:self-stretch"
                >
                    <ChevronRight
                        aria-hidden
                        className={cn(
                            "size-3.5 shrink-0 text-fg-tertiary transition-transform duration-150",
                            !collapsed && "rotate-90",
                        )}
                    />
                    {heading}
                </button>
            ) : (
                heading
            )}
            {actions && (
                <span
                    className={cn(
                        "ml-auto flex",
                        !actionsVisible &&
                            "opacity-0 transition-opacity max-md:opacity-100 duration-150 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 group-hover:duration-0 group-has-data-popup-open:opacity-100",
                    )}
                >
                    {actions}
                </span>
            )}
        </div>
    )
})

export const RESPONSIVE_ROW =
    "@max-md/panel:h-auto @max-md/panel:min-h-[calc(var(--spacing-row)*1.6)] max-md:h-auto max-md:min-h-[calc(var(--spacing-row)*1.6)] max-md:py-2.5"

const rowVariants = cva(
    "press-row group relative flex h-row items-center gap-3 px-4 text-ui max-md:text-row transition-colors duration-150 hover:bg-hover hover:duration-0 focus-visible:-outline-offset-2 has-focus-visible:bg-hover data-focused:bg-hover data-[focused=keyboard]:shadow-[inset_2px_0_0_var(--focus)] data-selected:bg-selected data-selected:hover:bg-selected",
    {
        variants: {
            variant: {
                inset: "-mx-3 rounded-md px-3",
                divided: "border-line-secondary/60 border-b",
            },
        },
        defaultVariants: { variant: "divided" },
    },
)

export type ListRowProps = ComponentProps<"div"> &
    VariantProps<typeof rowVariants> & {
        selected?: boolean
        focused?: boolean | "keyboard"
        render?: ReactElement
    }

export const ListRow = memo(function ListRow({
    variant,
    selected,
    focused,
    className,
    children,
    render,
    ...props
}: ListRowProps) {
    return useRender({
        defaultTagName: "div",
        render,
        props: mergeProps<"div">(
            {
                ...({
                    "data-list-row": "",
                    "data-selected": selected || undefined,
                    "data-focused": focused || undefined,
                } as object),
                className: cn(rowVariants({ variant }), className),
                children,
            },
            props,
        ),
    })
})

const STRETCHED_LINK =
    "min-w-0 font-medium text-fg-secondary after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus focus-visible:after:-outline-offset-2"

export type RowTitleLinkProps = { link?: ReactElement; title?: string; className?: string; children: ReactNode }

/** A row's title link; its stretched hit area makes the whole (positioned) row the tap target. */
export function RowTitleLink({ link, title, className, children }: RowTitleLinkProps) {
    return useRender({
        defaultTagName: link ? "a" : "span",
        render: link,
        props: {
            title,
            className: cn(STRETCHED_LINK, className),
            children,
            // A press on it is a press on the row, not on a control inside the row.
            ...({ "data-row-target": link ? "" : undefined } as object),
        },
    })
}

export type TwoLineRowProps = Omit<ListRowProps, "render" | "title" | "children"> & {
    title: ReactNode
    /** Second line, muted: key, state, time. */
    meta?: ReactNode
    icon?: ReactNode
    /** At the right edge, 44 px tall at most one control, e.g. a RowMenu. */
    trailing?: ReactNode
    /** The link element; its stretched hit area makes the whole row the tap target. */
    render?: ReactElement
}

/** The phone list row: title on up to two lines, a meta line, at least 56 px tall. */
export const TwoLineRow = memo(function TwoLineRow({
    title,
    meta,
    icon,
    trailing,
    render,
    className,
    ...props
}: TwoLineRowProps) {
    return (
        <ListRow {...props} className={cn("h-auto min-h-14 py-2", className)}>
            {icon && <span className="grid shrink-0 place-items-center text-fg-tertiary">{icon}</span>}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <RowTitleLink link={render} className="line-clamp-2">
                    {title}
                </RowTitleLink>
                {meta && <span className="min-w-0 truncate text-fg-tertiary text-meta">{meta}</span>}
            </span>
            {trailing && <span className="relative z-[1] -mr-2 flex shrink-0 items-center">{trailing}</span>}
        </ListRow>
    )
})

const ROW_SELECTOR = "[data-list-row]"
const NAV_IGNORED = "input,textarea,select,[contenteditable],[role=menu],[role=listbox],[aria-expanded=true]"

function rowFocusTarget(row: HTMLElement): HTMLElement | null {
    if (row.tabIndex >= 0) return row
    return row.querySelector<HTMLElement>("a[href],button:not([tabindex='-1']),[tabindex='0']")
}

export type ListHeaderProps = ComponentProps<"div">

export function ListHeader({ className, ...props }: ListHeaderProps) {
    return (
        <div
            className={cn(
                "flex @max-md/panel:hidden h-band items-center gap-3 px-4 text-fg-tertiary text-meta max-md:hidden",
                className,
            )}
            {...props}
        />
    )
}

export type ListProps = Omit<ComponentProps<"div">, "aria-label" | "aria-labelledby"> & {
    "aria-label": string
}

export function List({ onKeyDown, className, ...props }: ListProps) {
    return (
        // biome-ignore lint/a11y/useSemanticElements: rows are links or buttons (not <li>), which a list role would orphan
        <div
            role="group"
            className={cn("flex flex-col", className)}
            onKeyDown={(event) => {
                onKeyDown?.(event)
                if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
                const target = event.target as HTMLElement
                if (target.closest(NAV_IGNORED)) return
                const current = target.closest<HTMLElement>(ROW_SELECTOR)
                if (!current) return
                const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW_SELECTOR)]
                const index = rows.indexOf(current)
                const ahead = event.key === "ArrowDown" ? rows.slice(index + 1) : rows.slice(0, index).reverse()
                const next = ahead.find(rowFocusTarget)
                const focus = next && rowFocusTarget(next)
                if (!focus) return
                event.preventDefault()
                focus.focus()
            }}
            {...props}
        />
    )
}
