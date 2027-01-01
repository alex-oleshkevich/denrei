import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { Ellipsis } from "lucide-react"
import { type ComponentProps, createContext, type MouseEventHandler, memo, type ReactNode, use } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { Skeleton } from "../ui/skeleton"
import { type AgentChange, CORNER_BADGE, useAgentMotion, ValueSwap } from "./agent-change"
import { BottomSheet } from "./bottom-sheet"
import { usePickerOpen } from "./pickers/PickerList"

const PropStripContext = createContext(false)

export const usePropStrip = () => use(PropStripContext)

export type PropStripProps = {
    /** Key properties shown as value chips. */
    children: ReactNode
    /** The complete property list as normal rows. Opens in a bottom sheet from a "More" chip after the chips. */
    more?: ReactNode
    /** Controls the "More" sheet, so a command can open it. */
    moreOpen?: boolean
    onMoreOpenChange?: (open: boolean) => void
}

/** Lays the property groups out as one scrollable row of chips. */
export function PropStrip({ children, more, moreOpen, onMoreOpenChange }: PropStripProps) {
    const [open, setOpen] = usePickerOpen(moreOpen, onMoreOpenChange)
    return (
        <div className="flex min-w-0 items-center gap-controls-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]">
            <PropStripContext value={true}>{children}</PropStripContext>
            {more && (
                <>
                    <button
                        type="button"
                        onClick={() => setOpen(true)}
                        aria-label="More properties"
                        aria-haspopup="dialog"
                        aria-expanded={open}
                        className="press-shrink flex h-control shrink-0 items-center gap-1.5 rounded-full border border-line-secondary px-3 font-medium text-fg-secondary text-ui outline-none transition-colors duration-150 hover:bg-band focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        <Ellipsis aria-hidden className="size-3.5" />
                        More
                    </button>
                    <BottomSheet open={open} onOpenChange={setOpen} title="Properties">
                        <PropStripContext value={false}>{more}</PropStripContext>
                    </BottomSheet>
                </>
            )}
        </div>
    )
}

export type PropGroupProps = {
    title: ReactNode
    action?: ReactNode
    children: ReactNode
}

export const PropGroup = memo(function PropGroup({ title, action, children }: PropGroupProps) {
    const strip = usePropStrip()
    return (
        <section className={strip ? "contents" : "mb-4"}>
            <div className={strip ? "contents" : "mb-1 flex items-center justify-between gap-2"}>
                <h2 className={cn("px-2 font-[540] text-fg-tertiary text-meta", strip && "sr-only")}>{title}</h2>
                {action}
            </div>
            <div className={strip ? "contents" : "flex flex-col"}>{children}</div>
        </section>
    )
})

export type LoadedPropGroupProps = {
    title: string
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
    /** Without rows the group is hidden. */
    children: readonly ReactNode[]
}

/** A property group whose rows come from the server. */
export function LoadedPropGroup({ title, isLoading, hasError, onRetry, children }: LoadedPropGroupProps) {
    if (!isLoading && !hasError && children.length === 0) return null
    const subject = title.toLowerCase()
    return (
        <PropGroup title={title}>
            {hasError ? (
                <div className="flex items-center gap-2 px-2 text-meta">
                    <p role="alert" className="min-w-0 truncate text-error">
                        Could not load {subject}.
                    </p>
                    <Button variant="ghost" size="sm" onClick={onRetry}>
                        Retry
                    </Button>
                </div>
            ) : isLoading ? (
                <div role="status" aria-label={`Loading ${subject}`} className="flex flex-col gap-1.5 px-2 py-1.5">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-3 w-1/2" />
                </div>
            ) : (
                children
            )}
        </PropGroup>
    )
}

export type PropRowProps = useRender.ComponentProps<"button"> & {
    icon: ReactNode
    /** The property name, visible in rows on phones and read out everywhere. */
    label?: string
    /** Shown in the muted tone when `children` is empty, e.g. "No epic"; next to a visible `label` it is "None". */
    emptyText?: string
    /** What an agent just changed. The row shows it when `changeValue` is what changed. */
    change?: AgentChange
    changeValue?: string | number | null
}

export const PropRow = memo(function PropRow({
    icon,
    label,
    emptyText = "None",
    change,
    changeValue,
    className,
    children,
    render,
    ...props
}: PropRowProps) {
    const strip = usePropStrip()
    const motion = useAgentMotion(changeValue, change, CORNER_BADGE)
    const name = label && <span className={strip ? "sr-only" : "shrink-0 text-fg-tertiary md:sr-only"}>{label}</span>
    return useRender({
        defaultTagName: "button",
        render,
        props: mergeProps<"button">(
            {
                type: render ? undefined : "button",
                className: cn(
                    "flex h-item w-full min-w-0 items-center gap-2.5 rounded-md px-2 text-left font-medium text-fg-secondary text-ui transition-colors duration-150 hover:bg-band hover:text-fg-primary hover:duration-0 disabled:hover:bg-transparent disabled:hover:text-fg-secondary aria-expanded:bg-band aria-expanded:text-fg-primary",
                    strip
                        ? "press-shrink h-touch w-auto max-w-full shrink-0 gap-1.5 rounded-full border border-line-secondary px-3 outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:h-control"
                        : "press-row max-md:text-row",
                    motion.className,
                    "relative",
                    className,
                ),
                children: (
                    <>
                        {strip && name}
                        <span aria-hidden className="grid size-4 shrink-0 place-items-center [&_svg]:size-3.5">
                            <ValueSwap value={changeValue} change={change}>
                                {icon}
                            </ValueSwap>
                        </span>
                        {!strip && name}
                        <span className={cn("min-w-0 flex-1 truncate", label && !strip && "max-md:text-right")}>
                            <ValueSwap value={changeValue} change={change} truncates>
                                {children ?? (
                                    <span className="text-fg-tertiary">
                                        <span className={cn(label && "max-md:hidden")}>{emptyText}</span>
                                        {label && <span className="md:hidden">None</span>}
                                    </span>
                                )}
                            </ValueSwap>
                        </span>
                        {motion.badge}
                    </>
                ),
            },
            props,
        ),
    })
})

export type ItemRowProps = Omit<ComponentProps<"div">, "children"> & {
    /** What an agent just changed. The row shows it when `changeValue` is what changed. */
    change?: AgentChange
    changeValue?: string
    /** Takes the row out with a fade. */
    isLeaving?: boolean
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
    change,
    changeValue,
    isLeaving,
    className,
    ...props
}: ItemRowProps) {
    const motion = useAgentMotion(changeValue, change, CORNER_BADGE)
    return (
        <div
            data-list-row
            className={cn(
                "press-row group/row relative -mx-2 flex min-h-prop w-[calc(100%+1rem)] items-start gap-2.5 rounded-lg px-2 text-ui max-md:text-row outline-none transition-colors duration-150 hover:bg-band hover:duration-0 focus-visible:ring-2 focus-visible:ring-focus",
                isLeaving ? "change-out" : motion.className,
                className,
            )}
            {...props}
        >
            {motion.badge}
            {onIndicatorClick ? (
                <button
                    type="button"
                    aria-label={indicatorLabel}
                    title={indicatorLabel}
                    onClick={onIndicatorClick}
                    className="press-shrink -mx-1 grid h-prop w-6 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
