import { ListHeader } from "@denrei/kit/components/app/list"
import { RowColumn } from "@denrei/kit/components/app/responsive"
import { cn } from "@denrei/kit/lib/utils"
import { ArrowDown } from "lucide-react"
import { memo } from "react"
import type { EpicOrder } from "./epics-search"

export const epicColumn = {
    status: "w-28",
    lead: "w-36",
    target: "w-24",
    issues: "w-12 justify-end",
    progress: "w-20",
    actions: "w-control shrink-0",
} as const

export type EpicColumnsHeaderProps = { orderBy: EpicOrder; onOrder: (order: EpicOrder) => void }

export const EpicColumnsHeader = memo(function EpicColumnsHeader({ orderBy, onOrder }: EpicColumnsHeaderProps) {
    const sortable = (order: EpicOrder, label: string, className: string) => (
        <button
            type="button"
            aria-pressed={orderBy === order}
            onClick={() => onOrder(order)}
            className={cn(
                "press-shrink flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md hover:text-fg-secondary",
                orderBy === order && "text-fg-secondary",
                className,
            )}
        >
            {label}
            {orderBy === order && <ArrowDown aria-hidden className="size-3" />}
        </button>
    )
    return (
        <ListHeader className="sticky top-0 z-10 shrink-0 border-line-secondary border-b bg-band">
            {sortable("name", "Name", "mr-auto pl-5")}
            <span className={cn("flex shrink-0", epicColumn.status)}>Status</span>
            <RowColumn priority={4}>
                <span className={cn("flex", epicColumn.lead)}>Lead</span>
            </RowColumn>
            <RowColumn priority={3}>{sortable("target", "Target date", epicColumn.target)}</RowColumn>
            <RowColumn priority={2}>
                <span className={cn("flex", epicColumn.issues)}>Issues</span>
            </RowColumn>
            <RowColumn priority={1}>{sortable("progress", "Progress", epicColumn.progress)}</RowColumn>
            <span className={epicColumn.actions} aria-hidden />
        </ListHeader>
    )
})
