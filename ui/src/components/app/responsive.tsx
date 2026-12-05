// Responsive primitives: every container-query class of the app lives here, so behavior is consistent and fixable in
// one place. They query the `@container/panel` that PanelLayout sets; outside a panel container no query matches and
// the wide layout shows.
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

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
