// Responsive primitives: every container-query class of the app lives here, so behavior is consistent and fixable in
// one place. They query the `@container/panel` that PanelLayout sets; outside a panel container no query matches and
// the wide layout shows.
import { ChevronDown } from "lucide-react"
import { type ReactNode, useState } from "react"
import { cn } from "../../lib/utils"

export type RowColumnPriority = 1 | 2 | 3 | 4 | 5

export type RowColumnProps = {
    /** Higher priority = hidden sooner. p5 hides below `@7xl/panel`, p4 `@5xl`, p3 `@3xl`, p2 `@xl`, p1 `@md`. */
    priority: RowColumnPriority
    className?: string
    children: ReactNode
}

// Full class names so Tailwind can see them.
const rowColumnClass: Record<RowColumnPriority, string> = {
    5: "@max-7xl/panel:hidden",
    4: "@max-5xl/panel:hidden",
    3: "@max-3xl/panel:hidden",
    2: "@max-xl/panel:hidden",
    1: "@max-md/panel:hidden",
}

/**
 * One optional column of a list row. `display: contents` keeps the wrapped children laid out by the row itself;
 * below the panel width for its priority it is `display: none`. The title (and usually status) is never wrapped.
 */
export function RowColumn({ priority, className, children }: RowColumnProps) {
    return <span className={cn("contents", rowColumnClass[priority], className)}>{children}</span>
}

export type SplitViewProps = {
    main: ReactNode
    aside: ReactNode
    asideLabel: string
    asideFirstWhenStacked?: boolean
    asideSummary?: ReactNode
    storageKey: string
    asideForcedOpen?: boolean
}

function readStored(key: string): boolean {
    try {
        return localStorage.getItem(key) === "1"
    } catch {
        return false
    }
}

export function SplitView({
    main,
    aside,
    asideLabel,
    asideFirstWhenStacked,
    asideSummary,
    storageKey,
    asideForcedOpen,
}: SplitViewProps) {
    const [storedOpen, setStackedOpen] = useState(() => readStored(storageKey))
    const stackedOpen = storedOpen || Boolean(asideForcedOpen)
    const toggleStacked = () => {
        const next = !storedOpen
        setStackedOpen(next)
        try {
            localStorage.setItem(storageKey, next ? "1" : "0")
        } catch {
            // storage unavailable (private mode): the choice lasts for this view only
        }
    }
    return (
        <div className="flex min-h-0 min-w-0 flex-1 @5xl/panel:flex-row flex-col overflow-auto @5xl/panel:overflow-hidden">
            <div className="@container/main flex min-w-0 @5xl/panel:flex-1 flex-col @5xl/panel:overflow-auto">
                {main}
            </div>
            <aside
                aria-label={asideLabel}
                className={cn(
                    "@container/aside flex @5xl/panel:w-70 shrink-0 flex-col @5xl/panel:overflow-auto @5xl/panel:border-line-secondary @5xl/panel:border-l",
                    asideFirstWhenStacked && "@5xl/panel:order-none order-first",
                )}
            >
                <button
                    type="button"
                    aria-expanded={stackedOpen}
                    onClick={toggleStacked}
                    className="flex @5xl/panel:hidden h-band shrink-0 items-center gap-1.5 border-line-secondary border-b px-4 font-medium text-fg-secondary text-ui outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
                >
                    <ChevronDown className={cn("size-3.5 transition-transform", !stackedOpen && "-rotate-90")} />
                    {asideLabel}
                    {asideSummary && (
                        <span className="ml-auto flex items-center gap-2 text-fg-tertiary">{asideSummary}</span>
                    )}
                </button>
                <div className={cn("px-4 pb-4 @5xl/panel:pt-3", !stackedOpen && "@5xl/panel:block hidden")}>
                    {aside}
                </div>
            </aside>
        </div>
    )
}
