import { memo } from "react"
import { cn } from "../../lib/utils"

export type TocHeading = { id: string; level: 1 | 2 | 3; text: string }

export type OutlineMinimapProps = {
    headings: readonly TocHeading[]
    active?: string
    onJump: (id: string) => void
    className?: string
}

const indent = { 1: "pl-2", 2: "pl-2", 3: "pl-5" }
const dash = { 1: "w-4", 2: "w-3", 3: "w-2" }

export const OutlineMinimap = memo(function OutlineMinimap({
    headings,
    active,
    onJump,
    className,
}: OutlineMinimapProps) {
    if (headings.length === 0) return null
    return (
        <nav aria-label="On this page" className={cn("group/toc flex max-h-full flex-col", className)}>
            <ol aria-hidden className="flex min-h-0 flex-col overflow-hidden items-start gap-2.5 py-2 pl-1">
                {headings.map((heading) => (
                    <li
                        key={heading.id}
                        className={cn(
                            "h-[3px] shrink-0 rounded-full",
                            dash[heading.level],
                            heading.id === active ? "bg-fg-secondary" : "bg-fg-quaternary",
                        )}
                    />
                ))}
            </ol>
            <div className="pointer-events-none absolute top-0 left-0 z-10 flex max-h-[60vh] w-[240px] flex-col overflow-y-auto rounded-lg bg-popover p-1 opacity-0 shadow-medium ring-1 ring-line-primary transition-opacity duration-150 group-focus-within/toc:pointer-events-auto group-focus-within/toc:opacity-100 group-hover/toc:pointer-events-auto group-hover/toc:opacity-100 group-hover/toc:duration-0">
                <p className="flex h-item items-center px-2.5 font-medium text-fg-tertiary text-meta">On this page</p>
                {headings.map((heading) => (
                    <button
                        key={heading.id}
                        type="button"
                        aria-current={heading.id === active ? "location" : undefined}
                        onClick={() => onJump(heading.id)}
                        className={cn(
                            "flex h-item min-w-0 shrink-0 items-center rounded-md pr-2.5 text-left text-ui transition-colors duration-150 hover:bg-band hover:duration-0",
                            indent[heading.level],
                            heading.id === active
                                ? "font-medium text-fg-primary"
                                : "text-fg-tertiary hover:text-fg-secondary",
                        )}
                    >
                        <span className="truncate">{heading.text || "Untitled heading"}</span>
                    </button>
                ))}
            </div>
        </nav>
    )
})
