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

const itemStyles = new Map<number, CSSProperties>()

/** The style of a virtual list item at `top`, cached so a memoized row keeps its props on scroll. */
export function positionStyle(top: number): CSSProperties {
    let style = itemStyles.get(top)
    if (!style) {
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
                "group sticky top-0 z-10 flex h-band items-center gap-2 bg-band text-ui",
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
                    className="-my-1 flex min-w-0 items-center gap-2 rounded-md py-1 pr-1.5 pl-1 hover:bg-hover"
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
                            "opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 group-hover:duration-0 group-has-data-popup-open:opacity-100",
                    )}
                >
                    {actions}
                </span>
            )}
        </div>
    )
})

const rowVariants = cva(
    "group relative flex h-row items-center gap-3 px-4 text-ui transition-colors duration-150 hover:bg-hover hover:duration-0 focus-visible:-outline-offset-2 has-focus-visible:bg-hover data-focused:bg-hover data-selected:bg-selected data-selected:hover:bg-selected",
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
        focused?: boolean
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
                "flex @max-md/panel:hidden h-band items-center gap-3 px-4 text-fg-tertiary text-meta",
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
                const next = rows[rows.indexOf(current) + (event.key === "ArrowDown" ? 1 : -1)]
                const focus = next && rowFocusTarget(next)
                if (!focus) return
                event.preventDefault()
                focus.focus()
            }}
            {...props}
        />
    )
}
