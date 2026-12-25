import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { type ComponentProps, type MouseEventHandler, memo, type ReactNode } from "react"
import { cn } from "../../lib/utils"

export type PropGroupProps = { title: ReactNode; action?: ReactNode; children: ReactNode }

export const PropGroup = memo(function PropGroup({ title, action, children }: PropGroupProps) {
    return (
        <section className="mb-4">
            <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="px-2 font-[540] text-fg-tertiary text-meta">{title}</h2>
                {action}
            </div>
            <div className="flex flex-col">{children}</div>
        </section>
    )
})

export type PropRowProps = useRender.ComponentProps<"button"> & {
    icon: ReactNode
}

export const PropRow = memo(function PropRow({ icon, className, children, render, ...props }: PropRowProps) {
    return useRender({
        defaultTagName: "button",
        render,
        props: mergeProps<"button">(
            {
                type: render ? undefined : "button",
                className: cn(
                    "flex h-control w-full min-w-0 items-center gap-2.5 rounded-md px-2 text-left font-medium text-fg-secondary text-ui transition-colors duration-150 hover:bg-band hover:text-fg-primary hover:duration-0 disabled:hover:bg-transparent disabled:hover:text-fg-secondary aria-expanded:bg-band aria-expanded:text-fg-primary",
                    className,
                ),
                children: (
                    <>
                        <span aria-hidden className="grid size-4 shrink-0 place-items-center [&_svg]:size-3.5">
                            {icon}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{children}</span>
                    </>
                ),
            },
            props,
        ),
    })
})

export type ItemRowProps = Omit<ComponentProps<"div">, "children"> & {
    indicator: ReactNode
    indicatorLabel?: string
    onIndicatorClick?: MouseEventHandler<HTMLButtonElement>
    text: ReactNode
    meta?: ReactNode
    muted?: boolean
}

export const ItemRow = memo(function ItemRow({
    indicator,
    indicatorLabel,
    onIndicatorClick,
    text,
    meta,
    muted,
    className,
    ...props
}: ItemRowProps) {
    return (
        <div
            data-list-row
            className={cn(
                "group/row -mx-2 flex min-h-prop w-[calc(100%+1rem)] items-start gap-2.5 rounded-lg px-2 text-ui outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus",
                className,
            )}
            {...props}
        >
            {onIndicatorClick ? (
                <button
                    type="button"
                    aria-label={indicatorLabel}
                    title={indicatorLabel}
                    onClick={onIndicatorClick}
                    className="-mx-1 grid h-prop w-6 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                    {indicator}
                </button>
            ) : (
                <span className="grid h-prop w-4 shrink-0 place-items-center">{indicator}</span>
            )}
            <div
                className={cn(
                    "wrap-anywhere min-w-0 flex-1 py-[calc((var(--spacing-prop)-1lh)/2)]",
                    muted ? "text-fg-tertiary" : "text-fg-secondary",
                )}
            >
                {text}
            </div>
            {meta && (
                <div className="flex h-prop shrink-0 items-center gap-2 text-fg-tertiary text-meta opacity-0 focus-within:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
                    {meta}
                </div>
            )}
        </div>
    )
})
