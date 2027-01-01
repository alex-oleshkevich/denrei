import { useDroppable } from "@dnd-kit/core"
import { ChevronsLeft, ChevronsRight } from "lucide-react"
import { Children, memo, type ReactNode, type Ref } from "react"
import { cn } from "../../lib/utils"

const hover = "transition-colors duration-150 hover:duration-0"
const toggle = `press-shrink grid size-6 place-items-center rounded-md text-fg-tertiary outline-none hover:bg-band hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus ${hover}`

export type BoardColumnProps = {
    id: string
    title: string
    icon?: ReactNode
    actions?: ReactNode
    empty?: ReactNode
    /** The title is already shown above the column, e.g. by tabs. */
    hidesHeader?: boolean
    collapsed?: boolean
    onCollapsedChange?: (collapsed: boolean) => void
    bodyRef?: Ref<HTMLDivElement>
    bodyClassName?: string
    className?: string
    children?: ReactNode
}

export const BoardColumn = memo(function BoardColumn({
    id,
    title,
    icon,
    actions,
    empty,
    hidesHeader = false,
    collapsed = false,
    onCollapsedChange,
    bodyRef,
    bodyClassName,
    className,
    children,
}: BoardColumnProps) {
    const { setNodeRef, isOver } = useDroppable({ id })
    const surface = cn("rounded-card bg-band/40 transition-colors", isOver && "bg-band ring-1 ring-line-secondary")

    if (collapsed) {
        return (
            <section
                ref={setNodeRef}
                aria-label={title}
                className={cn("flex min-h-32 w-10 shrink-0 flex-col items-center gap-2 py-3", surface, className)}
            >
                <span aria-hidden>{icon}</span>
                <button
                    type="button"
                    aria-label={`Show ${title}`}
                    aria-expanded={false}
                    onClick={() => onCollapsedChange?.(false)}
                    className={`press-row flex min-h-0 flex-1 flex-col items-center gap-2 rounded-card text-fg-secondary text-ui outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus ${hover}`}
                >
                    <span className="max-h-48 truncate font-medium [writing-mode:vertical-rl]">{title}</span>
                    <ChevronsRight aria-hidden className="mt-auto size-3.5 text-fg-tertiary" />
                </button>
            </section>
        )
    }

    return (
        <section
            ref={setNodeRef}
            aria-label={title}
            className={cn(
                "@container/card flex w-80 min-w-[260px] max-w-[340px] shrink-0 flex-col max-md:w-full max-md:max-w-none",
                surface,
                className,
            )}
        >
            <div className={cn("flex h-row shrink-0 items-center gap-2 pr-3 pl-4 text-ui", hidesHeader && "sr-only")}>
                {icon}
                <h2 className="truncate font-medium text-fg-secondary">{title}</h2>
                <div className="ml-auto flex items-center gap-controls-0.5">
                    {actions}
                    {onCollapsedChange && (
                        <button
                            type="button"
                            aria-label={`Hide ${title}`}
                            aria-expanded
                            onClick={() => onCollapsedChange(true)}
                            className={toggle}
                        >
                            <ChevronsLeft aria-hidden className="size-3.5" />
                        </button>
                    )}
                </div>
            </div>
            <div
                ref={bodyRef}
                className={cn(
                    "flex min-h-24 flex-col gap-2 overflow-y-auto px-2 pb-2",
                    hidesHeader && "pt-2",
                    bodyClassName,
                )}
            >
                {Children.count(children) === 0 && empty ? (
                    <p className="px-2 py-6 text-center text-fg-tertiary text-ui">{empty}</p>
                ) : (
                    children
                )}
            </div>
        </section>
    )
})
