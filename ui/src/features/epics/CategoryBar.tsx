import { StackedBar } from "@denrei/kit/components/app/stacked-bar"
import { cn } from "@denrei/kit/lib/utils"
import { type CategoryCounts, type StatusCategory, StatusIcon } from "@/features/issues"

type Category = { category: StatusCategory; label: string; barClass: string }

const CATEGORIES: readonly Category[] = [
    { category: "completed", label: "Completed", barClass: "bg-status-completed" },
    { category: "started", label: "In progress", barClass: "bg-status-started" },
    { category: "unstarted", label: "Todo", barClass: "bg-status-unstarted" },
    { category: "backlog", label: "Backlog", barClass: "bg-status-backlog" },
    { category: "canceled", label: "Canceled", barClass: "bg-status-canceled" },
    { category: "duplicate", label: "Duplicate", barClass: "bg-status-canceled" },
]

export type CategoryBarProps = { counts: CategoryCounts; className?: string }

export function CategoryBar({ counts, className }: CategoryBarProps) {
    const segments = CATEGORIES.map(({ category, label, barClass }) => ({
        value: counts[category],
        label,
        className: barClass,
    }))
    return <StackedBar segments={segments} emptyLabel="No issues" className={cn("md:max-w-[420px]", className)} />
}

export type CategoryLegendProps = { counts: CategoryCounts }

export function CategoryLegend({ counts }: CategoryLegendProps) {
    return (
        <ul className="flex flex-col">
            {CATEGORIES.filter(({ category }) => counts[category] > 0).map(({ category, label }) => (
                <li key={category} className="flex h-control items-center gap-2.5 px-2 text-fg-secondary text-ui">
                    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
                        <StatusIcon status={{ name: label, category }} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <span className="tabular text-fg-tertiary text-meta">{counts[category]}</span>
                </li>
            ))}
        </ul>
    )
}
